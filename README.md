# Pix Seguro 🛡️

Extensão para Google Chrome que verifica se um **código Pix (copia e cola) ou QR Code** é seguro antes de você pagar.

## O que ela verifica

| Verificação | Como |
| --- | --- |
| **Código Pix válido** | Decodifica o BR Code (EMV/TLV), confere o **CRC16** (detecta código adulterado), chave, moeda e país. |
| **Quem recebe** | Mostra nome, cidade, valor e tipo da chave. Alerta quando o dinheiro vai para **pessoa física (CPF)**. |
| **Nome da loja × recebedor** | Compara o recebedor com título, domínio e razão social do CNPJ. Reconhece chave Pix de e-mail do próprio site/grupo (ex.: `@mercadolibre.com`). Em marketplaces (Mercado Livre, Shopee…) e plataformas de pagamento (Mercado Pago, PagSeguro…) o item é só informativo; em lojas comuns, recebedor sem relação gera alerta. |
| **Idade do site** | Consulta a data de registro via **RDAP do Registro.br** (`.br`) ou servidor RDAP oficial (IANA) / rdap.org. Site novo + produto caro = alto risco. |
| **CNPJ da loja** | Procura CNPJs válidos na página e consulta na **BrasilAPI**; se ela estiver no limite (429) ou fora do ar, usa **Minha Receita** e **CNPJ.ws**. Resultados ficam em cache por 7 dias. |
| **CNPJ da chave Pix** | Se a chave é um CNPJ, consulta e compara com o CNPJ do site. |
| **Descontos absurdos** | "80% OFF", "de R$ 8.999 por R$ 1.399"… |
| **Urgência** | "Só hoje", "últimas unidades"… |

As verificações rodam no **service worker** da extensão: dá para fechar o popup, trocar de aba e voltar — o código e o resultado ficam salvos **por aba** (até a aba mudar de página ou ser fechada).

Ao mostrar o resultado, o popup traz primeiro um guia curto de **como usar as informações** para decidir se a compra é confiável.

Formas de entrada: colar o código, **colar a imagem** do QR (Ctrl+V), **enviar imagem**, **ler o QR da tela** (print da aba) ou usar o código Pix detectado automaticamente na página.

## Stack

React 18 + TypeScript + Vite · Manifest V3 · sem IA, só verificações determinísticas · [@cainho_dev/lumio-ui](../lumio) (design system) · styled-components · jsQR · tldts · Vitest

## Rodando localmente

```bash
npm install
npm run build      # gera a pasta dist/
```

### Carregar no Chrome

1. Abra `chrome://extensions`
2. Ative **Modo do desenvolvedor** (canto superior direito)
3. Clique em **Carregar sem compactação** e selecione a pasta **`dist/`** deste projeto
4. Fixe o ícone 🛡️ na barra do Chrome (ícone de quebra-cabeça → alfinete)

Durante o desenvolvimento use `npm run dev` (rebuild automático) e clique em ↻ no card da extensão em `chrome://extensions` após cada alteração.

### Loja de exemplo para testar

```bash
npm run demo       # abre http://localhost:5180
```

A página tem três cenários no topo: **Loja suspeita**, **Loja coerente** e **Código adulterado**. Abra um deles, clique no ícone da extensão e:
- clique em **Usar este código** (detectado na página), ou
- clique em **Ler QR da tela**, ou
- copie o código da caixa de texto e cole no popup.

> Em `localhost` a verificação de idade do domínio aparece como "N/A" (não há domínio público). Teste também em lojas reais.

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run build` | Typecheck + build de produção em `dist/` |
| `npm run dev` | Build em modo watch |
| `npm test` | Testes unitários (decodificador Pix, heurísticas e veredito) |
| `npm run demo` | Servidor da loja de exemplo |
| `npm run icons` | Regera os ícones PNG a partir de `assets/logo.webp` |

## Estrutura

```
public/manifest.json       Manifest V3
popup.html                 Entrada do popup
src/popup/                 UI (React + Lumio UI)
src/lib/pix.ts             Decodificador BR Code + CRC16
src/lib/analyze.ts         Orquestração das verificações e veredito
src/background.ts          Service worker: executa a análise em segundo plano
src/lib/tabState.ts        Estado por aba (chrome.storage.session)
src/lib/cache.ts           Cache persistente com validade (CNPJ e RDAP)
src/lib/services.ts        RDAP (Registro.br / IANA) e CNPJ (BrasilAPI → Minha Receita → CNPJ.ws)
src/lib/pageSignals.ts     CNPJs, preços, descontos, urgência
src/lib/page.ts            Leitura da aba ativa e QR Code (jsQR)
demo/                      Loja de exemplo
vendor/                    Pacote local da lumio-ui
```

## Sobre a lumio-ui

A versão publicada no npm (`1.3.0`) ainda não tem os componentes novos (Card, Alert, Accordion, ThemeProvider…). Por isso o projeto usa o pacote gerado a partir da pasta local `../lumio` (`vendor/cainho_dev-lumio-ui-1.3.0.tgz`). Depois de publicar a nova versão, basta `npm i @cainho_dev/lumio-ui@latest` e remover o alias em `vite.config.ts`.

## Privacidade

Nada é salvo nem enviado a servidores próprios. As únicas requisições externas são para RDAP (domínio do site) e bases públicas de CNPJ (BrasilAPI, Minha Receita, CNPJ.ws).

> ⚠️ A extensão ajuda a identificar riscos, mas não garante a legitimidade de uma loja.
