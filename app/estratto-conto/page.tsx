import { ProtectedPage } from "@/components/session-frame";
import { SectionHeading } from "@/components/section-heading";

export default function EstrattoContoPage() {
  return (
    <ProtectedPage>
      <SectionHeading
      title="Estratto Conto"
      text="Prospetto con intestazione dell'agente o della mandataria. Per ogni polizza indica il premio, l'importo da pagare e la provvigione dovuta all'intermediario. Con il pagamento diretto al fornitore a monte la polizza resta nel prospetto: il premio e la provvigione ci sono, l'importo da pagare è zero."
    />
    </ProtectedPage>
  );
}
