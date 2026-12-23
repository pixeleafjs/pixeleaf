// Deliberately hostile content belongs in consumer tests, away from public articles.
export const longPhoto = {
  title: "A long photograph title " + "Unbroken".repeat(34),
  place: "Riverbank".repeat(20),
  description: ("The trail follows the river. ".repeat(20) + "\n\n").repeat(6),
  metadata: { Collection: "Landscape".repeat(60), Link: "https://example.test/" + "a".repeat(600) },
  caption: "A multi-line caption. ".repeat(30),
  credit: "Photographer".repeat(30),
};
