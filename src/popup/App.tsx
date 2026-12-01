import { useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { Accordion, Alert, Badge, Button, Card, Progress, Spinner, Textarea, useTheme } from "@cainho_dev/lumio-ui";
import {
  LuCircleCheck,
  LuCircleMinus,
  LuCloudOff,
  LuImageUp,
  LuInfo,
  LuOctagonAlert,
  LuQrCode,
  LuRotateCcw,
  LuScanLine,
  LuShieldAlert,
  LuShieldCheck,
  LuShieldX,
  LuTriangleAlert,
} from "react-icons/lu";
import { decodeQrFromFile, decodeQrFromVisibleTab } from "../lib/page";
import { parsePix, PixParseError } from "../lib/pix";
import { classifyQr } from "../lib/qrContent";
import { formatBrl } from "../lib/text";
import type { CheckResult, CheckStatus, Verdict } from "../lib/types";
import * as S from "./styles";
import { useTabSession } from "./useTabSession";

type Intent = "success" | "info" | "warning" | "danger" | "neutral" | "primary";

const STATUS_UI: Record<CheckStatus, { intent: Intent; label: string; icon: ReactNode }> = {
  ok: { intent: "success", label: "OK", icon: <LuCircleCheck /> },
  info: { intent: "info", label: "Info", icon: <LuInfo /> },
  warning: { intent: "warning", label: "Atenção", icon: <LuTriangleAlert /> },
  danger: { intent: "danger", label: "Risco", icon: <LuOctagonAlert /> },
  error: { intent: "neutral", label: "Falhou", icon: <LuCloudOff /> },
  skipped: { intent: "neutral", label: "N/A", icon: <LuCircleMinus /> },
};

const VERDICT_UI: Record<Verdict, { title: string; text: string; icon: ReactNode; intent: Intent }> = {
  seguro: {
    title: "Nenhum sinal de golpe",
    text: "As verificações não encontraram problemas. Ainda assim, confira os dados antes de confirmar no app do banco.",
    icon: <LuShieldCheck className="verdict-icon" />,
    intent: "success",
  },
  atencao: {
    title: "Atenção antes de pagar",
    text: "Encontramos sinais que merecem cuidado. Leia os alertas abaixo.",
    icon: <LuShieldAlert className="verdict-icon" />,
    intent: "warning",
  },
  perigo: {
    title: "Alto risco de golpe",
    text: "Vários sinais típicos de fraude. Recomendamos NÃO pagar este Pix.",
    icon: <LuShieldX className="verdict-icon" />,
    intent: "danger",
  },
  invalido: {
    title: "Código Pix inválido",
    text: "O código está corrompido ou foi adulterado. Não pague.",
    icon: <LuShieldX className="verdict-icon" />,
    intent: "danger",
  },
};

export function App() {
  const theme = useTheme();
  const fileInput = useRef<HTMLInputElement>(null);
  const s = useTabSession();
  const { page, code, qrInfo, job } = s;

  const [inputError, setInputError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [qrBusy, setQrBusy] = useState(false);
  const [starting, setStarting] = useState(false);

  const pageCandidate = page?.pixCandidates.find((c) => c !== code);
  const report = job?.report;
  const pix = job?.pix;
  const analyzing = starting || (job?.status === "running" && !s.interrupted);

  function applyDecoded(text: string | null, source: string) {
    s.setQrInfo(undefined);
    setNotice(undefined);
    if (!text) {
      setInputError(`Nenhum QR Code encontrado ${source}.`);
      return;
    }
    const kind = classifyQr(text, page?.hostname);
    setInputError(undefined);
    if (kind.kind !== "pix") {
      s.setQrInfo(kind);
      return;
    }
    s.setCode(text);
    setNotice(`QR Code lido ${source}.`);
  }

  async function scanScreen() {
    setQrBusy(true);
    try {
      applyDecoded(await decodeQrFromVisibleTab(), "na tela");
    } catch (e) {
      setInputError(`Não foi possível capturar a tela: ${e instanceof Error ? e.message : e}`);
    } finally {
      setQrBusy(false);
    }
  }

  async function readFile(file: Blob) {
    setQrBusy(true);
    try {
      applyDecoded(await decodeQrFromFile(file), "na imagem");
    } catch {
      setInputError("Não foi possível abrir essa imagem.");
    } finally {
      setQrBusy(false);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (image) {
      e.preventDefault();
      void readFile(image);
    }
  }

  async function verify() {
    setNotice(undefined);
    try {
      parsePix(code);
      setInputError(undefined);
    } catch (e) {
      setInputError(e instanceof PixParseError ? e.message : "Não foi possível ler este código.");
      return;
    }
    setStarting(true);
    try {
      await s.start();
    } catch (e) {
      setInputError(`Não foi possível iniciar a verificação: ${e instanceof Error ? e.message : e}`);
    } finally {
      setStarting(false);
    }
  }

  async function reset() {
    setInputError(undefined);
    setNotice(undefined);
    await s.clear();
  }

  const verdictUi = report ? VERDICT_UI[report.verdict] : undefined;
  const intentColor = (i: Intent) => theme.colors[i];
  const showForm = !report && !analyzing && job?.status !== "error";

  return (
    <S.Shell>
      <S.Header>
        <S.Logo src="icons/icon128.png" alt="" />
        <S.Brand>
          <h1>Pix Seguro</h1>
          <p>{page === undefined ? "Lendo a página…" : page ? page.hostname : "Página atual não pode ser analisada"}</p>
        </S.Brand>
        {(report || job?.status === "error" || s.interrupted) && (
          <Button variant="ghost" size="sm" leftIcon={<LuRotateCcw />} onClick={reset}>
            Nova
          </Button>
        )}
      </S.Header>

      {!s.restored && <Spinner label="Carregando" />}

      {s.restored && analyzing && (
        <Card variant="outlined" padding="md">
          <Card.Body>
            <Progress label="Verificando código, domínio e CNPJ…" size="sm" />
            <S.Muted style={{ marginTop: 8 }}>Pode fechar o popup: a verificação continua e o resultado fica salvo nesta aba.</S.Muted>
          </Card.Body>
        </Card>
      )}

      {s.interrupted && job?.status === "running" && (
        <Alert intent="warning" title="A verificação foi interrompida" actions={<Button size="xs" onClick={verify}>Tentar de novo</Button>}>
          O Chrome encerrou o processo em segundo plano antes de terminar.
        </Alert>
      )}

      {s.workerMissing && (
        <Alert intent="warning" title="Recarregue a extensão">
          A extensão foi atualizada, mas o Chrome ainda usa a versão antiga. Abra chrome://extensions e clique em ↻ no
          Pix Seguro. Até lá, a verificação roda só enquanto o popup estiver aberto.
        </Alert>
      )}

      {job?.status === "error" && (
        <Alert intent="danger" title="Não foi possível verificar">
          {job.error}
        </Alert>
      )}

      {s.restored && showForm && (
        <>
          {qrInfo && (
            <Alert intent={qrInfo.intent} title={qrInfo.title} icon={<LuQrCode />} onClose={() => s.setQrInfo(undefined)}>
              {qrInfo.message}
            </Alert>
          )}

          {pageCandidate && (
            <Alert
              intent="info"
              title="Encontramos um código Pix nesta página"
              icon={<LuQrCode />}
              actions={
                <Button size="xs" variant="soft" intent="info" onClick={() => s.setCode(pageCandidate)}>
                  Usar este código
                </Button>
              }
            >
              {pageCandidate.slice(0, 48)}…
            </Alert>
          )}

          <Textarea
            label="Código Pix (copia e cola)"
            placeholder="Cole aqui o código que começa com 000201… ou cole a imagem do QR Code"
            value={code}
            onChange={(e) => s.setCode(e.target.value)}
            onPaste={onPaste}
            rows={4}
            resize="none"
            error={inputError}
            helperText={notice}
            width="100%"
            spellCheck={false}
          />

          <S.Row>
            <Button variant="outline" size="sm" leftIcon={<LuScanLine />} onClick={scanScreen} loading={qrBusy} disabled={!page}>
              Ler QR da tela
            </Button>
            <Button variant="outline" size="sm" leftIcon={<LuImageUp />} onClick={() => fileInput.current?.click()} disabled={qrBusy}>
              Enviar imagem
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readFile(f);
                e.target.value = "";
              }}
            />
          </S.Row>

          <Button fullWidth size="lg" leftIcon={<LuShieldCheck />} onClick={verify} disabled={!code.trim()}>
            Verificar Pix
          </Button>

          <S.Muted>
            Verificamos a estrutura do código, quem recebe, a idade do domínio (RDAP/Registro.br), o CNPJ (BrasilAPI) e
            sinais de golpe na página. Nenhum dado é salvo fora do seu navegador.
          </S.Muted>
        </>
      )}

      {report && verdictUi && (
        <>
          <ResultGuide />

          <S.VerdictBox
            $tone={intentColor(verdictUi.intent)}
            $fg={theme.colors[`${verdictUi.intent}Contrast` as "successContrast"]}
            role="status"
          >
            {verdictUi.icon}
            <div>
              <h2>{verdictUi.title}</h2>
              <p>{verdictUi.text}</p>
            </div>
          </S.VerdictBox>

          {report.verdict !== "invalido" && (
            <Progress value={report.score} intent={verdictUi.intent} label="Pontuação de confiança" showValue size="sm" />
          )}

          {pix && (
            <Card variant="outlined" padding="sm">
              <Card.Header
                title={pix.merchantName || "Recebedor sem nome"}
                subtitle={`${pix.merchantCity || "—"}${pix.amount !== undefined ? ` · ${formatBrl(pix.amount)}` : " · valor livre"}`}
                action={<Badge intent={pix.isDynamic ? "info" : "neutral"}>{pix.isDynamic ? "Dinâmico" : "Estático"}</Badge>}
              />
            </Card>
          )}

          <Accordion variant="separated" allowMultiple items={report.checks.map((c) => toAccordionItem(c, intentColor))} />

          <S.Footer>
            Esta ferramenta ajuda a identificar riscos, mas não garante a legitimidade da loja. Na dúvida, não pague.
          </S.Footer>
        </>
      )}
    </S.Shell>
  );
}

/** Explica, antes dos resultados, como usar as informações para decidir. */
function ResultGuide() {
  return (
    <Alert intent="info" variant="outline" title="Como usar este resultado">
      <S.GuideList>
        <li>
          Cada item abaixo é um sinal: <strong>OK</strong> está confirmado, <strong>Atenção</strong> pede que você
          confira com a loja e <strong>Risco</strong> é um forte indício de golpe.
        </li>
        <li>
          Um alerta isolado pode ser normal. Vários juntos — site novo, preço muito abaixo do mercado, sem CNPJ, recebedor
          com outro nome — indicam golpe: <strong>não pague</strong>.
        </li>
        <li>No app do banco, confira se o nome do recebedor é o mesmo mostrado aqui antes de confirmar.</li>
        <li>Na dúvida, prefira cartão de crédito ou o pagamento dentro do marketplace, que permitem contestação.</li>
      </S.GuideList>
    </Alert>
  );
}

function toAccordionItem(c: CheckResult, color: (i: Intent) => string) {
  const ui = STATUS_UI[c.status];
  return {
    id: c.id,
    icon: <S.StatusIcon $color={color(ui.intent)}>{ui.icon}</S.StatusIcon>,
    title: (
      <S.CheckTitle>
        {c.title}
        <Badge intent={ui.intent} size="sm">
          {ui.label}
        </Badge>
      </S.CheckTitle>
    ),
    subtitle: c.message,
    content: c.details?.length ? (
      <S.DetailList>
        {c.details.map((d) => (
          <div key={d.label + d.value} style={{ display: "contents" }}>
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          </div>
        ))}
      </S.DetailList>
    ) : (
      <S.Muted>Sem detalhes adicionais.</S.Muted>
    ),
  };
}
