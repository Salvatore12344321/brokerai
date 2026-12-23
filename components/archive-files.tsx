import type { ArchiveFile, ArchiveGroup } from "@/lib/archive";

export function ArchiveFiles({ files }: { files: ArchiveFile[] }) {
  return (
    <div className="mt-2">
      <ul className="flex flex-col gap-1">
        {files.map((file) => (
          <li key={file.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <a
              className="font-medium text-[#c45c26] underline-offset-2 hover:underline"
              href={`/api/documento/${file.id}`}
              target="_blank"
              rel="noopener"
            >
              {file.etichetta}
            </a>
            <span className="text-[#5e584f]">{file.nome}</span>
            <span className="text-[#5e584f]">{file.quando}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Fascicolo({
  files = [],
  groups,
  empty,
}: {
  files?: ArchiveFile[];
  groups?: ArchiveGroup[];
  empty: string;
}) {
  const sections = groups ?? (files.length ? [{ titolo: "", files }] : []);
  const count = sections.reduce((sum, group) => sum + group.files.length + (group.nota && group.files.length === 0 ? 1 : 0), 0);
  if (count === 0) return <span className="text-[#5e584f]">{empty}</span>;
  const label = count === 1 ? "1 elemento" : `${count} elementi`;
  return (
    <details>
      <summary className="cursor-pointer font-medium text-[#14222e]">{label}</summary>
      {sections.map((group) => (
        <div key={group.titolo || "documenti"} className="mt-2">
          {group.titolo ? <p className="text-xs font-semibold tracking-wide text-[#5e584f] uppercase">{group.titolo}</p> : null}
          {group.nota ? <p className="text-sm text-[#5e584f]">{group.nota}</p> : null}
          {group.files.length ? <ArchiveFiles files={group.files} /> : null}
        </div>
      ))}
    </details>
  );
}
