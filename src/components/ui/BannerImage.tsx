import { MediaImage } from './MediaImage';

interface BannerImageProps {
  src?: string | null;
  skeleton?: boolean;
  imgClassName?: string;
}

/**
 * A wide picture at the top of a page. All of it shows below the header, and its top edge is
 * stretched up behind the header. The parent starts at the top of the page and hides overflow.
 */
export function BannerImage({ src, skeleton, imgClassName = '' }: BannerImageProps) {
  const image = `h-full w-full object-cover object-top ${imgClassName}`;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 top-14 sm:top-16">
      <MediaImage
        src={src}
        skeleton={false}
        className="absolute inset-0 origin-top -scale-y-[12] bg-transparent"
        imgClassName={image}
      />
      <MediaImage
        src={src}
        skeleton={skeleton}
        className="absolute inset-0 bg-transparent"
        imgClassName={image}
      />
    </div>
  );
}
