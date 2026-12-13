import Image from "next/image";

import { rawImage } from "@/templates/raw-image";

/** The logo, cropped to the header's 145×42 box (110 wide on a phone) the
 * way the design has it: a square picture with the mark across its middle
 * fills the box edge to edge. */
export function StoryLogo({ src, alt }: { src: string; alt: string }) {
  return (
    <Image
      className="logo"
      src={src}
      alt={alt}
      width={290}
      height={84}
      sizes="145px"
      priority
      unoptimized={rawImage(src)}
    />
  );
}
