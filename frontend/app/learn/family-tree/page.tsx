import Link from "next/link";
import { FamilyTree } from "@/components/learn/FamilyTree";
import { GuideHero, NextGuide, Timeline } from "@/components/learn/GuideBits";
import { Callout, Figure, Section, Steps, Term } from "@/components/showcase/Story";
import { BCI_TIMELINE, TREE_LINKS, TREE_PAPERS, TREE_PEOPLE, guideBySlug } from "@/content/learn";

const guide = guideBySlug("family-tree");
export const metadata = { title: "Family tree", description: guide.hook };

const linkClass = "font-medium text-accent-600 hover:underline dark:text-accent-300";

export default function FamilyTreeGuide() {
  return (
    <article className="mx-auto max-w-5xl py-6">
      <GuideHero guide={guide} />

      <Section eyebrow="A family trade" title="Scientists have family trees too">
        <p>
          Researchers are trained by researchers. A PhD student spends years in one lab with a <Term id="doctoral-advisor">doctoral advisor</Term>,
          then often moves to another as a <Term id="postdoc">postdoc</Term> before starting a lab of their own. Along the way they inherit
          techniques, questions and habits of mind, and pass them on. Follow those links back and you get a family tree.
        </p>
        <p>
          Here are {TREE_PEOPLE.length - 1} people from computational neuroscience and{" "}
          <Term id="brain-computer-interface">brain–computer interfaces</Term>, joined by {TREE_LINKS.length} mentoring links and{" "}
          {TREE_PAPERS.length} papers written together. Each person has a row; time runs from left to right.
          Click anyone to light up who trained them, whom they trained and whom they published with, or ask how two people are connected.
          Switch to <strong>Circle</strong> to put one person in the middle, with their teachers above, their trainees below and the people
          they have written the most papers with around them.
        </p>
      </Section>

      <Figure
        label="Interactive · family tree"
        caption={
          <>
            An arrow runs from mentor to trainee, at the year of the degree for a PhD and at the year the training began otherwise (solid: PhD,
            dashed: postdoc, dotted: research training). An
            orange line joins the people who wrote a paper together (◆), at the year it came out. Mentors and trainees nearly always publish
            together, so each paper shown also brings together people who did not train each other: partners, co-advisors or collaborating
            labs. A selected, simplified slice of a much larger family. Each link was
            checked against CVs, lab and university pages, memoirs, Wikipedia,{" "}
            <a href="https://neurotree.org" className="underline hover:text-accent-600" target="_blank" rel="noreferrer">
              Neurotree
            </a>{" "}
            or the{" "}
            <a href="https://mathgenealogy.org" className="underline hover:text-accent-600" target="_blank" rel="noreferrer">
              Mathematics Genealogy Project
            </a>
            , and each paper against its publisher&apos;s record. In the Circle view, papers written together are counted from a{" "}
            <a href="https://openalex.org" className="underline hover:text-accent-600" target="_blank" rel="noreferrer">
              OpenAlex
            </a>{" "}
            snapshot: journal articles, reviews and letters only, leaving out preprints, book chapters and papers with more than 25 authors.
            OpenAlex sometimes splits one person or merges two with the same name, so treat the counts as close, not exact.
          </>
        }
      >
        <FamilyTree />
      </Figure>

      <Section eyebrow="Reading the tree" title="Three things it shows">
        <Steps
          items={[
            {
              title: "Tools travel with people",
              body: "Vernon Mountcastle was among the first to record single neurons in awake monkeys as they felt, looked and moved. His postdoc Apostolos Georgopoulos used that approach to discover the population vector, and Georgopoulos's postdoc Andrew Schwartz used it to drive robotic arms from brain activity.",
            },
            {
              title: "Physicists and AI researchers walked in",
              body: "John Hopfield, a physicist, supervised Terry Sejnowski and co-supervised Maneesh Sahani. Geoffrey Hinton, who trained Peter Dayan as a postdoc, shared the 2024 Nobel Prize in Physics with Hopfield for the ideas behind modern neural networks.",
            },
            {
              title: "Many BCI labs are cousins",
              body: "Krishna Shenoy trained with Richard Andersen, who trained with Mountcastle and Michael Merzenich. Mark Churchland and Byron Yu were both in Shenoy's lab. The orange lines show branches that look separate working together: BrainGate papers join Donoghue's and Shenoy's labs, and a speech BCI joins Karunesh Ganguly with Edward Chang, Merzenich's former student.",
            },
          ]}
        />
      </Section>

      <Section eyebrow="Firsts" title="How brain–computer interfaces grew up">
        <p>Many of the people in the tree appear in this short history. A branch of the tree often shows up as a run of firsts.</p>
      </Section>
      <div className="mb-12 max-w-3xl">
        <Timeline events={BCI_TIMELINE} />
      </div>

      <Section eyebrow="My branch" title="Where I fit in">
        <p>
          I have trained in four labs, so I have four academic parents on this map. Nicholas Hatsopoulos trained with Gilles Laurent and then John
          Donoghue, whose BrainGate team put the first Utah arrays in people. Ari Rosenberg did his PhD with David Bradley, who studied how we see 3D
          shape from motion, and then trained with Dora Angelaki, who studies how the senses combine. Aviad Hai did his PhD with Micha Spira and Joseph
          Shappir, who built electrodes that record from inside neurons, and then trained with Alan Jasanoff, who makes brain activity visible in MRI.
          Before neuroscience I worked with Hui Ma on reinforcement-learning control.
        </p>
        <p>
          The orange lines show where those branches meet the rest of the field: Hatsopoulos published with Sliman Bensmaia, and Bradley with
          Richard Andersen, of the Mountcastle family. The branches match the kinds of work on this site:{" "}
          <Link href="/research/cross-day-decoding" className={linkClass}>
            decoding movement
          </Link>
          ,{" "}
          <Link href="/research/3d-vision" className={linkClass}>
            seeing in 3D
          </Link>{" "}
          and{" "}
          <Link href="/learn/electrodes" className={linkClass}>
            recording hardware
          </Link>
          .
        </p>
      </Section>

      <div className="mb-12 max-w-3xl">
        <Callout title="Selected and simplified" tone="caution">
          This map leaves out far more people than it shows, including many of the women and the researchers outside Europe and North America
          who shaped these fields. Links describe one period of training each, not a whole relationship. Neurotree holds the full, community-edited
          tree.
        </Callout>
      </div>

      <NextGuide current={guide.slug} />
    </article>
  );
}
