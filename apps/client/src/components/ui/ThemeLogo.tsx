import Image from "next/image";

interface ThemeLogoProps {
  width?: number;
  height?: number;
  alt?: string;
}

export default function ThemeLogo({
  width = 150,
  height,
  alt = "Trainingload.ai",
}: ThemeLogoProps) {
  const resolvedHeight = height ?? Math.max(1, Math.round(width * 0.183));
  const style = { width, height: resolvedHeight };

  return (
    <>
      <Image
        src="/LOGO_DARK.svg"
        alt={alt}
        width={width}
        height={resolvedHeight}
        style={style}
        priority
        className="dark:hidden"
      />
      <Image
        src="/LOGO_LIGHT.svg"
        alt={alt}
        width={width}
        height={resolvedHeight}
        style={style}
        priority
        className="hidden dark:block"
      />
    </>
  );
}
