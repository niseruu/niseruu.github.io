import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRoute } from "astro";
import { PHOTO_FOLDER, publishedPhotos } from "../../../../data/coffee/catalog";

// With the photo flag off this list is empty, so no photo reaches the build output.
export const getStaticPaths = () => publishedPhotos.map((photo) => ({ params: { photo } }));

export const GET: APIRoute = ({ params }) =>
  new Response(new Uint8Array(readFileSync(join(PHOTO_FOLDER, params.photo!))), {
    headers: { "Content-Type": "image/webp" },
  });
