/**
 * Código QR con el logo del negocio al centro. El QR se genera con corrección de errores alta
 * (nivel H: se lee aunque falte hasta el 30 %), y el logo (22 % del ancho) tapa cerca del 7 % de los módulos, sobre un
 * recuadro blanco para que el lector distinga bien los módulos de alrededor.
 */
export function QrWithLogo({
  src,
  logo,
  alt,
  className = '',
}: {
  src: string;
  logo: string | null | undefined;
  alt: string;
  className?: string;
}) {
  return (
    <span className={`qr-logo relative inline-block ${className}`}>
      <img src={src} alt={alt} className="h-full w-full [image-rendering:pixelated]" />
      {logo && (
        <span className="absolute left-1/2 top-1/2 flex h-[22%] w-[22%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[18%] bg-white p-[2.5%]">
          <img
            src={logo}
            alt=""
            className="h-full w-full rounded-[14%] object-cover"
            referrerPolicy="no-referrer"
          />
        </span>
      )}
    </span>
  );
}
