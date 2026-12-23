export function identityLabel(tipo: string | null | undefined) {
  if (tipo === "cie") return "Carta d'identità";
  if (tipo === "codice_fiscale") return "Codice fiscale";
  if (tipo === "patente") return "Patente";
  if (tipo === "passaporto") return "Passaporto";
  return "Documento d'identità";
}
