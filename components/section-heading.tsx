export function SectionHeading({
  title,
  text,
}: {
  title: string;
  text?: string;
}) {
  return (
    <header>
      <h1 className="font-serif text-3xl tracking-tight text-[#14222e] sm:text-4xl">
        {title}
      </h1>
      {text ? <p className="mt-3 max-w-2xl text-base leading-7 text-[#5e584f]">{text}</p> : null}
    </header>
  );
}
