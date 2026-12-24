// A product's picture, fetched as a file the browser keeps (see lib/pictures.ts), so that a page
// full of products carries no drawings of its own.
export function ProductPicture({ file, name, className = '', eager = false }: { file: { url: string; width: number; height: number }; name: string; className?: string; /** For the one picture at the top of a page, which should not wait. */ eager?: boolean }) {
  return (
    // A vector drawing served by this app, already as small as it gets: the image optimiser has nothing to add.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={file.url}
      width={file.width}
      height={file.height}
      alt={name}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={`absolute inset-0 h-full w-full select-none object-contain ${className}`}
    />
  );
}
