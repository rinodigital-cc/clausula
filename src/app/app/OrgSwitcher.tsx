"use client";

import { usePathname } from "next/navigation";
import { IconSwap } from "@/ui/icons";

type Org = { orgId: string; orgName: string };

/**
 * Corretora ativa sempre visível no cabeçalho. Para quem participa de mais
 * de uma, vira um seletor: troca a corretora ativa e volta para a mesma
 * seção (Documentos continua em Documentos), nunca para uma lista misturada.
 */
export function OrgSwitcher({ current, others, action }: { current: string; others: Org[]; action: (form: FormData) => Promise<void> }) {
  const pathname = usePathname() ?? "/app";
  const section = pathname.split("/").slice(0, 3).join("/") || "/app";

  if (others.length === 0) {
    return <span className="org-current" title={current}>{current}</span>;
  }
  return (
    <details className="org-switch">
      <summary aria-label={`Corretora ativa: ${current}. Trocar de corretora`}>
        <span className="org-current">{current}</span>
        <IconSwap size={15} />
      </summary>
      <div className="menu" role="group" aria-label="Trocar de corretora">
        <div className="who">Você participa de {others.length + 1} corretoras. Cada uma tem documentos e conversas separados.</div>
        {others.map((o) => (
          <form key={o.orgId} action={action}>
            <input type="hidden" name="orgId" value={o.orgId} />
            <input type="hidden" name="voltar" value={section} />
            <button type="submit">Trocar para <b>{o.orgName}</b></button>
          </form>
        ))}
      </div>
    </details>
  );
}
