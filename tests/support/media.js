const assetBase =
  typeof document === "undefined" ? "./" : (document.documentElement.dataset.base ?? "./");
const photos = [
  [
    "woods-landscape",
    1600,
    1067,
    "Last light",
    "Sunset behind the pines and a rocky mountain trail.",
  ],
  [
    "mountain-portrait",
    900,
    1350,
    "Alpine blue",
    "Rowboats on a turquoise lake beneath steep cliffs.",
  ],
  ["lake-square", 1200, 1200, "Still water", "A wooden boathouse below low clouds in the valley."],
  [
    "forest-landscape",
    1800,
    1200,
    "Forest light",
    "Sunlight cuts across a path between tall tree trunks.",
  ],
  ["coast-portrait", 900, 1200, "Red canyon", "An empty road winds through rust-colored rock."],
  [
    "ridge-panorama",
    2000,
    700,
    "Across the valley",
    "Snow-covered peaks beyond a long, forested ridge.",
  ],
  ["forest-small", 480, 320, "Under the canopy", "A shaded path through the undergrowth."],
];

export const media = photos.map(([id, width, height, title, alt]) => ({
  id,
  width,
  height,
  title,
  alt,
  src: assetBase + "assets/" + id + ".jpg",
  placeholderSrc: assetBase + "assets/thumbs/" + id + ".webp",
  category:
    width < height
      ? "Portrait"
      : width === height
        ? "Square"
        : width / height > 2
          ? "Panorama"
          : "Landscape",
}));
media.push({
  id: "flower",
  src: assetBase + "assets/sample.webm",
  poster: assetBase + "assets/thumbs/flower.webp",
  width: 960,
  height: 540,
  title: "In bloom",
  alt: "A flower moving in the breeze.",
  category: "Video",
});
media.push({ id: "notes", title: "Field notes", category: "HTML", alt: "An editable text field." });

media[0].description = `The last light catches the tops of the pines. Below the ridge, a narrow trail cuts through the rocks and disappears into the trees.

The tallest tree stands just to the left of the setting sun. Zoom in to follow the outline of its branches against the pale sky, then return to Fit to see the layers of mountains in the distance.`;

export function captionSamples(index) {
  const passage =
    "A path winds through the pines. The light changes as the trail turns north, and a narrow opening reveals the far side of the valley.";
  switch (index) {
    case 1:
      return {
        category: "Field notes from the mountain forests along the western ridge",
        title:
          "Evening light along the forest path, where a quiet bend in the trail opens onto a valley framed by pines and distant peaks",
        description: (passage + "\n\n").repeat(80).slice(0, 10000),
        metadata: {
          Source: "https://example.org/" + "mountains".repeat(90),
          Collection: "Landscape".repeat(60),
        },
      };
    case 2:
      return {
        title: "A long walk\nalong the ridge\nafter sunset",
        description: passage + "\n\n" + passage,
      };
    case 3:
      return {
        title: "رحلة بين الجبال على ضفاف البحيرة",
        category: "جبال",
        description: "سماء صافية فوق البحيرة.",
      };
    case 4:
      return { title: "", category: "", description: "" };
    default:
      return {};
  }
}

export function photo(item) {
  if (typeof item === "number") return media[item];
  return {
    ...item,
    src: assetBase + "photos/" + item.id + ".webp",
    placeholderSrc: assetBase + "photos/thumbs/" + item.id + ".webp",
  };
}

export function previewSize(item) {
  const scale = 480 / Math.max(item.width, item.height);
  return { width: Math.round(item.width * scale), height: Math.round(item.height * scale) };
}

const landscapes = [
  {
    ...media[0],
    place: "Mountain trail",
    description:
      "The last light catches the tops of the pines. Below the ridge, a narrow trail winds through the rocks and disappears into the trees.",
  },
  {
    ...media[5],
    place: "Alpine foothills",
    description:
      "The trail follows the tree line. Beyond the valley, snow still covers the higher slopes.\n\nA thin ribbon of water catches the afternoon light far below.",
  },
  {
    ...media[3],
    place: "Forest path",
    description:
      "Sunlight falls across the path in narrow bands. The trees on the bend stand so close together that the next stretch of trail stays hidden.",
  },
  {
    ...media[2],
    place: "Lakeshore",
    description:
      "The peaks disappear into low cloud. The only straight line left is the roof of the boathouse.\n\nFor a moment the lake is calm enough to see the trees reflected in the water.",
  },
];
const pack = [
  ["front", "Front view", "Olive canvas backpack with a wide front pocket"],
  ["side", "Side view", "Side view of the backpack and slip pocket"],
  ["back", "Back view", "Back of the pack with padded shoulder straps"],
  ["detail", "Zipper detail", "Black zipper against the woven olive fabric"],
  ["trail", "On the trail", "A hiker wearing the pack on a mountain trail"],
].map(([id, title, alt]) => ({
  title,
  category: "Canvas backpack",
  description:
    id === "trail"
      ? "The pack sits high between the shoulders. The front pocket faces out, with the top handle just below the collar.\n\nCompare this view with the back and side views to see where the straps attach. Use the slider to look at the stitching along the top seam and the shape of the pocket."
      : alt,
  id,
  alt,
  src: assetBase + "assets/pack/" + id + ".webp",
  placeholderSrc: assetBase + "assets/pack/" + id + "-small.webp",
  width: 1536,
  height: 1024,
}));

export function headlessPhotos(kind, additional = []) {
  return kind === "product"
    ? pack
    : kind === "editorial"
      ? [
          landscapes[3],
          landscapes[0],
          landscapes[1],
          {
            ...landscapes[2],
            description: `The path starts in shade. Beyond the first few trunks a patch of sun falls across the ground, just wide enough to pick out a few roots and the edge of the trail.

From the ridge, the forest looked like a single dark band beneath the distant peaks. Here the trees stand far enough apart for the light to pass between them. The trunks break the view into narrow strips of gold and green.

At first the brightest part of the photograph draws the eye. Follow the path back towards the foreground and the smaller details begin to show. A low branch catches the light on one side. The bark below it is almost black.

A few steps further on, the bend disappears behind the trees. The line of the path is still visible in the angle of the shadows, running from the near edge of the frame into the clearing.`,
          },
        ]
      : [
          ...landscapes.map((item) => ({ ...item, metadata: { Collection: "Landscapes" } })),
          ...additional.map((item) => {
            const base = assetBase + "photos/";
            return {
              ...item,
              src: base + item.id + ".webp",
              placeholderSrc: base + "thumbs/" + item.id + ".webp",
              place: item.category,
              description: item.alt,
            };
          }),
        ];
}
