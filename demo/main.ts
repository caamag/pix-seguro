import QRCode from "qrcode";
import { buildPix } from "../src/lib/pix";

type Scenario = "golpe" | "legitima" | "adulterado";
const scenario = (new URLSearchParams(location.search).get("cenario") as Scenario) || "golpe";
document.querySelectorAll<HTMLAnchorElement>(".demo-bar a").forEach((a) => a.classList.toggle("active", a.dataset.c === scenario));

// Dados 100% fictícios. O CNPJ 98.765.432/0001-98 tem dígitos válidos, mas não existe na Receita (a consulta retorna "não encontrado").
const stores = {
  golpe: {
    name: "MEGA OFERTAS SHOP",
    brand: "#e11d48",
    product: "iPhone 15 Pro Max 256GB",
    from: "R$ 9.499,00",
    to: "R$ 1.399,00",
    pix: buildPix({ key: "52998224725", merchantName: "JOAO PEREIRA DA COSTA", merchantCity: "RECIFE", amount: 1399, txid: "MEGA1399" }),
    payments: "Pagamento exclusivo via PIX com aprovação imediata!",
    urgency: "<span class='badge'>85% OFF · Só hoje! Últimas unidades</span>",
    footer: "Mega Ofertas Shop © 2026 — Atendimento somente pelo WhatsApp",
  },
  legitima: {
    name: "Tecno Mais Eletrônicos",
    brand: "#5b4dac",
    product: "Fone Bluetooth TM-200",
    from: "R$ 299,90",
    to: "R$ 249,90",
    pix: buildPix({ key: "98765432000198", merchantName: "TECNO MAIS ELETRONICOS", merchantCity: "SAO PAULO", amount: 249.9, txid: "PED20261201" }),
    payments: "Pague com Pix, cartão de crédito em até 10x sem juros ou boleto bancário.",
    urgency: "<span class='badge' style='background:#15803d'>17% de desconto</span>",
    footer: "Tecno Mais Eletrônicos LTDA — CNPJ 98.765.432/0001-98 — Av. Paulista, 1000, São Paulo/SP — SAC 0800 000 0000",
  },
};
const base = scenario === "adulterado" ? stores.legitima : stores[scenario];
// "Adulterado": golpista trocou o nome do recebedor sem recalcular o CRC.
const pix = scenario === "adulterado" ? base.pix.replace("TECNO MAIS ELETRONICOS", "MARCOS SOUZA LIMA     ") : base.pix;

document.title = `${base.name} — Checkout`;
document.documentElement.style.setProperty("--brand", base.brand);
document.getElementById("app")!.innerHTML = `
  <header class="store">${base.name}</header>
  <main>
    <section class="card">
      <div class="product-img">📱</div>
      <h1>${base.product}</h1>
      ${base.urgency}
      <p>De <span class="old">${base.from}</span> por</p>
      <div class="price">${base.to}</div>
      <p>${base.payments}</p>
    </section>
    <aside class="card">
      <h2>Pague com Pix</h2>
      <canvas id="qr"></canvas>
      <p>Ou copie o código Pix copia e cola:</p>
      <textarea readonly>${pix}</textarea>
    </aside>
  </main>
  <footer>${base.footer}</footer>
`;
QRCode.toCanvas(document.getElementById("qr") as HTMLCanvasElement, pix, { width: 240, margin: 2 });
