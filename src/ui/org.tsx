import { IconLock } from "@/ui/icons";

/**
 * Faixa que deixa explícito de qual corretora é o conteúdo da tela.
 * Os documentos já são isolados por corretora no banco; isto torna o
 * isolamento visível para quem participa de mais de uma.
 */
export function OrgScope({ orgName, kind = "library" }: { orgName: string; kind?: "library" | "document" }) {
  return (
    <div className="org-scope" role="note" data-testid="org-scope">
      <IconLock size={16} />
      <span>
        {kind === "library" ? "Biblioteca da " : "Documento da biblioteca da "}
        <b>{orgName}</b>.{" "}
        {kind === "library" ? "Só esta corretora vê estes documentos." : "Só esta corretora vê este documento."}
      </span>
    </div>
  );
}

/**
 * Destino do envio, mostrado antes do botão. O campo oculto vai junto com o
 * formulário: se a corretora ativa mudar em outra aba, o envio é recusado em
 * vez de cair numa biblioteca diferente da que a pessoa viu.
 */
export function UploadDestination({ orgId, orgName }: { orgId: string; orgName: string }) {
  return (
    <div className="upload-dest" data-testid="upload-destination">
      <input type="hidden" name="corretora" value={orgId} />
      <span className="k">Enviando para</span>
      <b>{orgName}</b>
    </div>
  );
}
