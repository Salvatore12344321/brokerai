const ACCEPTED = /\.(pdf|jpe?g|png)$/i;

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (error: DOMException) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: Entry[]) => void, error?: (error: DOMException) => void) => void;
  };
};

export function isAcceptedDocument(file: File) {
  return ACCEPTED.test(file.name) || file.type === "application/pdf" || file.type === "image/jpeg" || file.type === "image/png";
}

export async function collectDroppedFiles(transfer: DataTransfer): Promise<{ files: File[]; folder: boolean }> {
  const entries: Entry[] = [];
  let folder = false;
  for (const item of transfer.items) {
    if (item.kind !== "file") continue;
    const entry = entryOf(item);
    if (!entry) continue;
    if (entry.isDirectory) folder = true;
    entries.push(entry);
  }

  if (entries.length) {
    const files: File[] = [];
    for (const entry of entries) files.push(...(await readEntry(entry)));
    return { files: unique(files), folder };
  }

  return { files: unique([...transfer.files].filter(isAcceptedDocument)), folder: false };
}

export function filesFromInput(list: FileList | null) {
  return unique([...(list ?? [])].filter(isAcceptedDocument));
}

function entryOf(item: DataTransferItem) {
  const reader = item as DataTransferItem & { webkitGetAsEntry?: () => Entry | null };
  return reader.webkitGetAsEntry?.() ?? null;
}

async function readEntry(entry: Entry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file?.(resolve, reject));
    return isAcceptedDocument(file) ? [file] : [];
  }
  if (!entry.isDirectory || !entry.createReader) return [];
  const children = await readAll(entry.createReader());
  const files: File[] = [];
  for (const child of children) files.push(...(await readEntry(child)));
  return files;
}

function readAll(reader: NonNullable<Entry["createReader"]> extends () => infer R ? R : never) {
  return new Promise<Entry[]>((resolve, reject) => {
    const all: Entry[] = [];
    const next = () => {
      reader.readEntries((batch) => {
        if (!batch.length) {
          resolve(all);
          return;
        }
        all.push(...batch);
        next();
      }, reject);
    };
    next();
  });
}

function unique(files: File[]) {
  const seen = new Set<string>();
  return files
    .filter((file) => {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => left.name.localeCompare(right.name, "it"));
}
