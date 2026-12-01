import styled, { createGlobalStyle, type DefaultTheme } from "styled-components";
import type { LumioTheme } from "@cainho_dev/lumio-ui";

/** O Lumio guarda o tema em `theme.lumio` dentro do ThemeProvider do styled-components. */
export const lumio = (p: { theme: DefaultTheme }) => (p.theme as unknown as { lumio: LumioTheme }).lumio;

export const GlobalStyle = createGlobalStyle`
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 420px;
    min-height: 200px;
    background: ${(p) => lumio(p).colors.background};
    color: ${(p) => lumio(p).colors.text};
    font-family: ${(p) => lumio(p).fonts.body};
    color-scheme: ${(p) => lumio(p).mode};
  }
  body { max-height: 600px; overflow-y: auto; }
`;

export const Shell = styled.main`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
`;

export const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
`;

export const Logo = styled.img`
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 10px;
`;

export const Brand = styled.div`
  flex: 1;
  min-width: 0;
  h1 { margin: 0; font-size: 1rem; line-height: 1.2; }
  p {
    margin: 0;
    font-size: 0.75rem;
    color: ${(p) => lumio(p).colors.textSubtle};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

export const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

export const Muted = styled.p`
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.5;
  color: ${(p) => lumio(p).colors.textSubtle};
`;

export const VerdictBox = styled.div<{ $tone: string; $fg: string }>`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border-radius: 14px;
  color: ${(p) => p.$fg};
  background: ${(p) => p.$tone};
  svg.verdict-icon { width: 40px; height: 40px; flex-shrink: 0; }
  h2 { margin: 0; font-size: 1.125rem; }
  p { margin: 2px 0 0; font-size: 0.8125rem; opacity: 0.92; line-height: 1.4; }
`;

export const DetailList = styled.dl`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 0;
  font-size: 0.75rem;
  dt { color: ${(p) => lumio(p).colors.textSubtle}; }
  dd { margin: 0; color: ${(p) => lumio(p).colors.text}; word-break: break-word; }
`;

export const CheckTitle = styled.span`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
`;

export const StatusIcon = styled.span<{ $color: string }>`
  display: inline-flex;
  color: ${(p) => p.$color};
  svg { width: 18px; height: 18px; }
`;

export const Footer = styled.footer`
  font-size: 0.6875rem;
  text-align: center;
  color: ${(p) => lumio(p).colors.textSubtle};
`;

export const GuideList = styled.ul`
  margin: 4px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  li::marker { color: currentColor; }
  strong { color: ${(p) => lumio(p).colors.text}; }
`;
