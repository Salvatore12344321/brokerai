import { ProtectedPage } from "@/components/session-frame";
import { SectionHeading } from "@/components/section-heading";

export default function SinistriPage() {
  return (
    <ProtectedPage>
      <SectionHeading
      title="Sinistri"
      text="Ogni sinistro resta legato alla polizza e al cliente: data dell'evento, numero, stato e descrizione."
    />
    </ProtectedPage>
  );
}
