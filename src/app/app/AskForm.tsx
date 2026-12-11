"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { askAction, type AskState } from "@/app/actions/consult";
import { IconArrowRight, IconSearch } from "@/ui/icons";

const STEPS = [
  "Procurando nos documentos da corretora…",
  "Conferindo os trechos encontrados…",
  "Separando exclusões, carências e condições…",
  "Montando a resposta com as fontes…",
];

function PendingSteps() {
  const { pending } = useFormStatus();
  return pending ? <PendingTimeline /> : null;
}

function PendingTimeline() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, STEPS.length - 1)), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="step-status" role="status" aria-live="polite">
      <span className="spinner" style={{ color: "var(--accent)" }} aria-hidden="true" />
      {STEPS[i]}
    </p>
  );
}

function AskButton({ compact }: { compact?: boolean }) {
  const { pending } = useFormStatus();
  if (compact) {
    return (
      <button type="submit" className="btn btn-primary btn-icon" disabled={pending} aria-disabled={pending} aria-label={pending ? "Consultando" : "Perguntar"}>
        {pending ? <span className="spinner" aria-hidden="true" /> : <IconArrowRight size={18} />}
      </button>
    );
  }
  return (
    <button type="submit" className="btn btn-primary" disabled={pending} aria-disabled={pending} style={{ minWidth: 132, minHeight: 50 }}>
      {pending ? <span className="spinner" aria-hidden="true" /> : null}
      {pending ? "Consultando" : "Perguntar"}
      {pending ? null : <IconArrowRight size={17} />}
    </button>
  );
}

type VoiceRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new () => VoiceRecognition;
  webkitSpeechRecognition?: new () => VoiceRecognition;
};

/** Motivo do erro do ditado em linguagem simples (códigos da Web Speech API). */
const VOICE_ERRORS: Record<string, string> = {
  "not-allowed": "O microfone está bloqueado para este site. Clique no cadeado ao lado do endereço, permita o microfone e tente de novo.",
  "service-not-allowed": "O microfone está bloqueado para este site. Clique no cadeado ao lado do endereço, permita o microfone e tente de novo.",
  "audio-capture": "Nenhum microfone foi encontrado. Confira se ele está ligado e escolhido no computador.",
  "no-speech": "Não ouvi nada. Clique no microfone e fale logo em seguida.",
  "network": "O ditado precisa de internet e não conseguiu conectar. Tente de novo ou digite.",
  "aborted": "Ditado interrompido.",
};

/**
 * Ditado: o texto aparece no campo enquanto a pessoa fala (resultado parcial),
 * e é substituído pela versão final quando o navegador termina de reconhecer.
 * `onText` recebe sempre a transcrição inteira desta sessão de ditado.
 */
function VoiceButton({ onStart, onText }: { onStart: () => void; onText: (text: string) => void }) {
  const { pending } = useFormStatus();
  const recognition = useRef<VoiceRecognition | null>(null);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => () => {
    const r = recognition.current;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      r.abort();
    }
  }, []);
  function toggle() {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const w = window as VoiceWindow;
    const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognition) {
      setNotice("Seu navegador não oferece ditado por voz. Digite sua pergunta normalmente.");
      return;
    }
    const r = new Recognition();
    r.lang = "pt-BR";
    r.continuous = false;
    r.interimResults = true;
    r.onresult = (event) => {
      const results = Array.from(event.results);
      const text = results.map((result) => result[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
      if (!text) return;
      onText(text);
      if (results.every((result) => result.isFinal)) setNotice("Revise a transcrição antes de enviar.");
    };
    r.onerror = (event) => setNotice(VOICE_ERRORS[event.error] ?? "Não foi possível reconhecer a voz agora. Tente de novo ou digite.");
    r.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = r;
    try {
      onStart();
      r.start();
      setListening(true);
      setNotice("Ouvindo… o texto aparece enquanto você fala (usa o serviço de voz do navegador).");
    } catch {
      recognition.current = null;
      setListening(false);
      setNotice("Não foi possível iniciar o microfone.");
    }
  }
  return (
    <span style={{ position: "relative", flexShrink: 0 }}>
      <button type="button" className="btn btn-icon" disabled={pending} aria-pressed={listening}
        aria-label={listening ? "Parar ditado" : "Ditar pergunta"} title={listening ? "Parar ditado" : "Ditar pergunta (serviço de voz do navegador)"}
        onClick={toggle}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {listening ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" /></>}
        </svg>
      </button>
      {notice ? <span role="status" style={{ position: "absolute", top: "100%", right: 0, zIndex: 2, width: 220, padding: 8, background: "var(--surface, Canvas)", color: "var(--text, CanvasText)", border: "1px solid currentColor", borderRadius: 6, fontSize: 12 }}>{notice}</span> : null}
    </span>
  );
}

export function AskForm({
  conversationId,
  insurers,
  suggestions = [],
  autoFocus = false,
  compact = false,
  placeholder = "Ex.: o residencial cobre queima de aparelho por oscilação de energia?",
}: {
  conversationId?: string;
  insurers: { id: string; name: string }[];
  suggestions?: string[];
  autoFocus?: boolean;
  compact?: boolean;
  placeholder?: string;
}) {
  const [state, action] = useActionState<AskState, FormData>(askAction, undefined);
  const [q, setQ] = useState(state?.question ?? "");
  const input = useRef<HTMLInputElement>(null);
  const dictationBase = useRef("");

  // Atalho "/" foca o campo de pergunta (exceto quando já se está digitando)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form action={action} className="stack" style={{ gap: "var(--s-3)" }}>
      {conversationId ? <input type="hidden" name="conversa" value={conversationId} /> : null}
      <div className={compact ? "ask-bar" : "ask-bar lg"}>
        <IconSearch />
        <label htmlFor="pergunta" className="sr-only">Sua pergunta</label>
        <input
          ref={input}
          id="pergunta"
          name="pergunta"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          maxLength={1000}
          required
          minLength={3}
          autoFocus={autoFocus}
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={state?.error ? "pergunta-erro" : undefined}
        />
        {insurers.length > 1 ? (
          <>
            <label htmlFor="seguradora" className="sr-only">Seguradora</label>
            <select id="seguradora" name="seguradora" defaultValue="">
              <option value="">Todas as seguradoras</option>
              {insurers.map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </select>
          </>
        ) : null}
        <VoiceButton
          onStart={() => { dictationBase.current = q.trim(); }}
          onText={(text) => setQ((dictationBase.current ? dictationBase.current + " " + text : text).slice(0, 1000))}
        />
        <AskButton compact={compact} />
      </div>
      <PendingSteps />
      {state?.error ? (
        <p id="pergunta-erro" className="alert alert-danger" role="alert">{state.error}</p>
      ) : null}
      {suggestions.length > 0 && !q ? (
        <div className="stack-sm">
          <span className="muted" style={{ fontSize: "var(--text-sm)", paddingLeft: 4 }}>Sugestões a partir dos documentos da corretora</span>
          <div className="suggestions">
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => { setQ(s); input.current?.focus(); }}>{s}</button>
            ))}
          </div>
        </div>
      ) : null}
    </form>
  );
}
