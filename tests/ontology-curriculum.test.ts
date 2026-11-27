import test from "node:test";
import assert from "node:assert/strict";
import { curriculum, validateCurriculum } from "../src/lib/curriculum/catalog";
import { tracksInDomain, validateTracks } from "../src/lib/curriculum/tracks";
import { readCoursePackage } from "../src/lib/curriculum/content";
import { readingSections } from "../src/lib/learning/reading-presentation";
import { registeredSources } from "../src/lib/content-pipeline/registry";

test("D72 ontology domain has >=17 verified public sources, 6 tracks, >=10 courses and >=30 zero-boilerplate lessons", async () => {
  validateCurriculum();
  validateTracks();

  const ontoSources = registeredSources.filter((s) =>
    s.domainIds.includes("ontology"),
  );
  assert.ok(
    ontoSources.length >= 17,
    `expected >=17 ontology sources, got ${ontoSources.length}`,
  );
  for (const s of ontoSources) {
    assert.match(s.url, /^https:\/\//);
  }

  const ontoTracks = tracksInDomain("ontology");
  assert.ok(ontoTracks.length >= 6);
  assert.ok(
    ontoTracks.some((t) => t.id === "operational-ontology-ai"),
    "missing operational-ontology-ai track",
  );

  const ontoCourses = curriculum.courses.filter(
    (c) => c.domainId === "ontology",
  );
  assert.ok(ontoCourses.length >= 10);

  const d72DeepCourses = new Set([
    "ontology-methodology-and-standards",
    "domain-ontology-evolution",
    "graph-construction",
    "entity-resolution",
    "semantic-query",
    "shacl-validation-and-graph-models",
    "operational-ontology-and-graphrag",
  ]);

  let totalLessons = 0;
  for (const c of ontoCourses) {
    assert.ok(c.lessons.length >= 3, `course ${c.id} has fewer than 3 lessons`);
    for (const l of c.lessons) {
      totalLessons++;
      const pack = await readCoursePackage(l.id);
      assert.ok(pack, `missing lesson package ${l.id}`);
      assert.equal(pack.snapshot.unit.id, l.id);
      assert.equal(pack.entryCheck.options.length, 3);
      assert.ok(pack.concepts.length >= 2);
      const chapters = readingSections(pack.snapshot.lesson, l.id).chapters;
      for (const concept of pack.concepts) {
        assert.ok(
          chapters.some((ch) => `${ch.title} ${ch.body}`.includes(concept)),
          `concept "${concept}" in ${l.id} must appear literally in a chapter for Star Map anchoring`,
        );
      }
      assert.ok(
        !/围绕《.*》掌握.*口径粒度/.test(pack.snapshot.lesson),
        `template boilerplate detected in ${l.id}`,
      );
      if (d72DeepCourses.has(c.id)) {
        assert.ok(
          pack.snapshot.lesson.includes("```"),
          `deep ontology lesson ${l.id} should contain concrete code/syntax examples`,
        );
      }
    }
  }
  assert.ok(totalLessons >= 30, `expected >=30 ontology lessons, got ${totalLessons}`);
});
