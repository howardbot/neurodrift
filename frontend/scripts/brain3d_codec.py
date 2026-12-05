#!/usr/bin/env python3
"""Compact storage for the 3D brain on /learn/brain-map (file format version 2).

    python3 scripts/brain3d_codec.py path/to/brain-v1.bin   # re-encode a version 1 file

make-brain-3d.py calls write() for every new build; run this by hand only to convert an
existing version 1 file. Needs only numpy.

Version 1 stored each mesh as int16 positions, uint16 triangle indices and uint8 labels, and
the server sent it uncompressed (1.48 MB). Version 2 keeps exactly the same geometry and
labels but lays them out so that gzip does far better (about 0.6 MB):

- triangles are sorted along a Morton (Z-order) curve of their centres, and vertices are
  renumbered in order of first use, so neighbouring triangles share recently used vertices;
- each index is stored as its distance below the highest vertex number used so far
  (0 means "the next new vertex"), which is almost always small;
- positions are stored as differences from the previous vertex, one axis at a time;
- every 16-bit array is split into its low bytes followed by its high bytes;
- the whole file is gzip-compressed, deterministically, so its content hash is stable.

Only the storage order changes: every triangle keeps its corners and winding, and every vertex
keeps its labels. write() checks this by decoding its own output before writing anything.
The file name carries the first 10 hex digits of the file's SHA-256, so browsers may cache it
forever (next.config.ts); lib/brain3dAsset.ts, also written here, points the site at it.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / "public" / "brain3d"
ASSET_TS = ROOT / "lib" / "brain3dAsset.ts"
LABELS = ("area", "lobe", "body")
MAGIC = b"BR3D"


def _blobs_reader(data: bytes) -> tuple[dict, int]:
    if data[:4] != MAGIC:
        raise ValueError("not a brain3d file")
    (head_len,) = struct.unpack("<I", data[4:8])
    return json.loads(data[8 : 8 + head_len]), 8 + head_len


def read_v1(data: bytes) -> tuple[dict, list[dict]]:
    """Header and meshes of a version 1 file: int16 positions (N, 3), faces (T, 3), labels."""
    header, base = _blobs_reader(data)
    if header.get("version") != 1:
        raise ValueError(f"expected a version 1 file, got version {header.get('version')}")
    meshes = []
    for info in header["meshes"]:
        v, t = info["vertices"], info["triangles"]
        meshes.append(
            {
                "info": {k: x for k, x in info.items() if k not in ("positions", "indices", *LABELS)},
                "positions": np.frombuffer(data, "<i2", v * 3, base + info["positions"]).reshape(-1, 3).copy(),
                "faces": np.frombuffer(data, "<u2", t * 3, base + info["indices"]).reshape(-1, 3).astype(np.int64),
                "labels": {k: np.frombuffer(data, np.uint8, v, base + info[k]).copy() for k in LABELS if k in info},
            }
        )
    return header, meshes


def _morton(q: np.ndarray) -> np.ndarray:
    """Interleave three 10-bit integer coordinates into one Z-order key."""

    def spread(x: np.ndarray) -> np.ndarray:
        x = x.astype(np.uint64) & np.uint64(0x3FF)
        for shift, mask in ((16, 0x030000FF), (8, 0x0300F00F), (4, 0x030C30C3), (2, 0x09249249)):
            x = (x | (x << np.uint64(shift))) & np.uint64(mask)
        return x

    return spread(q[:, 0]) | (spread(q[:, 1]) << np.uint64(1)) | (spread(q[:, 2]) << np.uint64(2))


def _planes(a: np.ndarray) -> bytes:
    """A 16-bit array as all its low bytes followed by all its high bytes."""
    u = np.ascontiguousarray(a).astype("<u2").view(np.uint8).reshape(-1, 2)
    return u[:, 0].tobytes() + u[:, 1].tobytes()


def _unplanes(blob: bytes, n: int, dtype: str) -> np.ndarray:
    b = np.frombuffer(blob, np.uint8, 2 * n)
    return (b[:n].astype(np.uint16) | (b[n:].astype(np.uint16) << 8)).view(dtype)


def _signed_volume(positions: np.ndarray, faces: np.ndarray, scale: float) -> float:
    """Signed volume (mm³) enclosed by the triangles: unchanged by reordering, sensitive to winding."""
    p = positions.astype(np.float64) * scale
    a, b, c = p[faces[:, 0]], p[faces[:, 1]], p[faces[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6)


def _reorder(positions: np.ndarray, faces: np.ndarray, labels: dict[str, np.ndarray]):
    centres = positions[faces].mean(axis=1)
    span = np.ptp(centres, axis=0)
    q = ((centres - centres.min(axis=0)) / np.where(span > 0, span, 1) * 1023).astype(np.uint64)
    faces = faces[np.argsort(_morton(q), kind="stable")]
    flat = faces.ravel()
    _, first = np.unique(flat, return_index=True)
    used_in_order = flat[np.sort(first)]
    unused = np.setdiff1d(np.arange(len(positions)), used_in_order)
    old_of_new = np.concatenate([used_in_order, unused])
    new_of_old = np.empty_like(old_of_new)
    new_of_old[old_of_new] = np.arange(len(old_of_new))
    return positions[old_of_new], new_of_old[faces], {k: x[old_of_new] for k, x in labels.items()}


def _encode_indices(faces: np.ndarray) -> np.ndarray:
    flat = faces.ravel()
    is_first = np.zeros(len(flat), np.int64)
    _, first = np.unique(flat, return_index=True)
    is_first[first] = 1
    high_water = np.cumsum(is_first) - is_first  # vertices introduced before this position
    code = high_water - flat
    assert (code >= 0).all() and (code[is_first == 1] == 0).all(), "vertices are not in first-use order"
    return code.astype(np.uint16)


def _decode_indices(code: np.ndarray) -> np.ndarray:
    out = np.empty(len(code), np.int64)
    high_water = 0
    for j, c in enumerate(code.tolist()):
        out[j] = high_water - c
        if c == 0:
            high_water += 1
    return out


def encode(header: dict, meshes: list[dict]) -> bytes:
    """The uncompressed version 2 file."""
    scale = header["scale"]
    blobs: list[bytes] = []
    offset = 0

    def add(blob: bytes) -> int:
        nonlocal offset
        start = offset
        pad = (-len(blob)) % 4
        blobs.append(blob + b"\0" * pad)
        offset += len(blob) + pad
        return start

    entries = []
    for m in meshes:
        positions, faces, labels = _reorder(m["positions"], m["faces"], m["labels"])
        deltas = np.diff(positions.astype(np.int32), axis=0, prepend=0).astype(np.int16)  # wraps like int16
        entry = dict(m["info"])
        entry["positions"] = add(b"".join(_planes(deltas[:, axis]) for axis in range(3)))
        entry["indices"] = add(_planes(_encode_indices(faces)))
        for k, x in labels.items():
            entry[k] = add(x.astype(np.uint8).tobytes())
        entry["check"] = {
            "sum": [int(s) for s in m["positions"].astype(np.int64).sum(axis=0)],
            "volume": round(_signed_volume(m["positions"], m["faces"], scale), 6),
        }
        entries.append(entry)
    head = json.dumps({**header, "version": 2, "meshes": entries}, separators=(",", ":")).encode()
    head += b" " * ((-len(head)) % 4)
    return MAGIC + struct.pack("<I", len(head)) + head + b"".join(blobs)


def decode(data: bytes) -> tuple[dict, list[dict]]:
    """Read a version 2 file (gunzipped) back into positions, faces and labels."""
    header, base = _blobs_reader(data)
    if header.get("version") != 2:
        raise ValueError(f"expected a version 2 file, got version {header.get('version')}")
    meshes = []
    for info in header["meshes"]:
        v, t = info["vertices"], info["triangles"]
        planes = data[base + info["positions"] : base + info["positions"] + 6 * v]
        deltas = np.stack([_unplanes(planes[2 * v * axis :], v, "<i2") for axis in range(3)], axis=1)
        positions = np.cumsum(deltas.astype(np.int64), axis=0)
        positions = ((positions + 32768) % 65536 - 32768).astype(np.int16)
        code = _unplanes(data[base + info["indices"] : base + info["indices"] + 6 * t], 3 * t, "<u2")
        faces = _decode_indices(code).reshape(-1, 3)
        labels = {k: np.frombuffer(data, np.uint8, v, base + info[k]) for k in LABELS if k in info}
        meshes.append({"info": info, "positions": positions, "faces": faces, "labels": labels})
    return header, meshes


def _same_geometry(a: dict, b: dict) -> bool:
    """True when both meshes have the same triangles (corners in the same cyclic order) and labels."""

    def canonical(m: dict) -> list[tuple]:
        corners = m["positions"][m["faces"]]  # (T, 3, 3)
        labs = [m["labels"][k][m["faces"]] for k in sorted(m["labels"])]  # each (T, 3)
        out = []
        for t in range(len(m["faces"])):
            rows = [tuple(corners[t, c]) + tuple(int(l[t, c]) for l in labs) for c in range(3)]
            k = rows.index(min(rows))  # rotate, never reflect: winding is part of the shape
            out.append(tuple(rows[k:] + rows[:k]))
        return sorted(out)

    return len(a["positions"]) == len(b["positions"]) and canonical(a) == canonical(b)


def write(header: dict, meshes: list[dict], folder: Path = FOLDER, asset_ts: Path = ASSET_TS) -> Path:
    """Encode, verify, gzip and write the model, replace older versions and update the site."""
    raw = encode(header, meshes)
    _, decoded = decode(raw)
    for original, back in zip(meshes, decoded, strict=True):
        name = original["info"]["name"]
        if not _same_geometry(original, back):
            raise SystemExit(f"{name}: decoding does not give back the same mesh; nothing written")
    packed = gzip.compress(raw, compresslevel=9, mtime=0)
    digest = hashlib.sha256(packed).hexdigest()[:10]
    path = folder / f"brain-v2.{digest}.bin.gz"
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("brain-v*.bin*"):
        if old != path:
            old.unlink()
    path.write_bytes(packed)
    asset_ts.write_text(
        "// Written by scripts/brain3d_codec.py; do not edit. The name carries the file's content\n"
        "// hash, so the file can be cached forever (next.config.ts).\n"
        f'export const BRAIN3D_FILE = "{path.name}";\n'
        "export const BRAIN3D_URL = `/brain3d/${BRAIN3D_FILE}`;\n"
    )
    return path


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    source = Path(sys.argv[1])
    data = source.read_bytes()
    header, meshes = read_v1(data)
    path = write(header, meshes)
    print(f"{source.name} ({len(data) / 1e6:.2f} MB) -> {path.relative_to(ROOT)} ({path.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
