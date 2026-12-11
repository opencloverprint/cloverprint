// The sample work on the landing page and in the reference screenshots:
// Georges Seurat's studies for "A Sunday on La Grande Jatte — 1884" and the
// finished painting. Real stages of a real work, from the Art Institute of
// Chicago's open-access collection (public domain, CC0).
//
// The files in site/art/ are the museum's own JPEGs at its standard 843 px
// width, exactly as its image server sent them: not edited, not re-encoded.
// Each sha256 below is that file's fingerprint; test/art.test.js checks them,
// so the fingerprints the page shows are the real ones. See site/art/CREDITS.md.

export const SOURCE = {
  artist: 'Georges Seurat',
  museum: 'The Art Institute of Chicago',
  license: 'CC0 1.0',
  page: (id) => `https://www.artic.edu/artworks/${id}`,
  image: (imageId) => `https://www.artic.edu/iiif/2/${imageId}/full/843,/0/default.jpg`,
};

// In the order of the museum's own dating. The four 1884 studies carry no
// finer date than the year, so their order among themselves is ours.
export const STAGES = [
  {
    file: '01-trees.jpg', name: '01 trees.jpg', label: 'Study of trees', es: 'Estudio de árboles', date: '1884',
    title: 'Trees (study for La Grande Jatte)', medium: 'Black Conté crayon on white laid paper',
    width: 843, height: 1096, sha256: '690427466241fb12dd3f355b673b8c3172aee664276cb1f82ce31a8491f6a0f6',
    id: 154022, imageId: 'd5ebfc97-c87c-b3ae-816f-5c8b519a082c', credit: 'Helen Regenstein Collection', ref: '1966.184',
  },
  {
    file: '02-tree-trunks.jpg', name: '02 tree trunks.jpg', label: 'Study of trunks', es: 'Estudio de troncos', date: '1884',
    title: 'Tree Trunks (study for La Grande Jatte)', medium: 'Black Conté crayon on ivory laid paper',
    width: 843, height: 652, sha256: 'de14a39803332c4c49cf2aec0789321f7738f7fa2909f278765e0aac4168916c',
    id: 69697, imageId: '630b093e-f171-764c-6cc7-4bbfb009f789', credit: 'Helen Regenstein Collection', ref: '1987.184',
  },
  {
    file: '03-oil-sketch.jpg', name: '03 oil sketch.jpg', label: 'Oil sketch', es: 'Boceto al óleo', date: '1884',
    title: 'Oil Sketch for "A Sunday on La Grande Jatte — 1884"', medium: 'Oil on panel',
    width: 843, height: 516, sha256: '05268a9f7af0e647a4e67a52d7539bd2cdff2ede15f3ce0656ed2b5086d9479c',
    id: 61616, imageId: '081be15c-8812-c174-eeb2-cf318a2e67cf', credit: 'Gift of Mary and Leigh Block', ref: '1981.15',
  },
  {
    file: '04-woman-walking.jpg', name: '04 woman walking.jpg', label: 'Woman walking', es: 'Mujer caminando', date: '1884',
    title: 'Woman Walking with a Parasol (study for La Grande Jatte)', medium: 'Conté crayon on cream laid paper',
    width: 843, height: 1083, sha256: '0cb1fad40536ad0ecc5f5b3f52e5fa37a34a66a1a4058c1fae9b4562589dd61d',
    id: 150774, imageId: 'c9c9d040-c715-9cc7-bf5d-b3e8d03690ba', credit: 'Bequest of Abby Aldrich Rockefeller', ref: '1999.8',
  },
  {
    file: '05-seated-woman.jpg', name: '05 seated woman.jpg', label: 'Seated woman', es: 'Mujer sentada', date: '1884/85',
    title: 'Seated Woman with a Parasol (study for La Grande Jatte)', medium: 'Black Conté crayon on ivory laid paper',
    width: 843, height: 1269, sha256: 'b438cdc65c744b1c675c3482e93c5f11ad720ee5f7ee6626dbd60437a9b55532',
    id: 150773, imageId: '8769be30-7bda-37f2-16a8-30e5396d47dc', credit: 'Bequest of Abby Aldrich Rockefeller', ref: '1999.7',
  },
  {
    file: '06-final.jpg', name: '06 final.jpg', label: 'Final painting', es: 'Pintura final', date: '1884–86',
    title: 'A Sunday on La Grande Jatte — 1884', medium: 'Oil on canvas',
    width: 843, height: 565, sha256: '90197c037e6041fcae1c35606b921b5b626d868c2ff21cd653edb640b3f6e2dd',
    id: 27992, imageId: '2d484387-2509-5e8e-2c43-22f9981972eb', credit: 'Helen Birch Bartlett Memorial Collection', ref: '1926.224',
  },
];

// Two more works by Seurat, so the sample vault in the screenshots looks lived in.
// The website itself doesn't load these.
export const EXTRAS = [
  {
    file: 'bathers-final-study.jpg', date: '1883',
    title: 'Final Study for "Bathers at Asnières"', medium: 'Oil on panel',
    width: 843, height: 526, sha256: '17bc6959a1c30451ee54e351e116aecf8bfe50b4853004c26fa1d31a1b3e81bc',
    id: 20199, imageId: '1db67905-d421-95bf-1e91-4b60dd776886', credit: 'Gift of the Adele R. Levy Fund, Inc.', ref: '1962.578',
  },
  {
    file: 'woman-with-a-muff.jpg', date: 'c. 1884',
    title: 'Woman with a Muff', medium: 'Black Conté crayon, with erasing, on ivory laid paper',
    width: 843, height: 1095, sha256: '5941589c6288b4572025b65b2ff60b825a775c5b0eb33dd67989020564fafc4e',
    id: 87159, imageId: '32b02a7c-7295-2def-86cc-b54de95ee7c4', credit: 'Gift of Robert Allerton', ref: '1926.716',
  },
];

// Works in the browser and in Node (as a file: URL).
export const artUrl = (file) => new URL(`./art/${file}`, import.meta.url).href;
export const stageUrl = (i) => artUrl(STAGES[i].file);
