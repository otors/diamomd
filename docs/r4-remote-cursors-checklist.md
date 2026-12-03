# Checklist manual — R4 Cursores Remotos

## Pré-requisitos

- API e Web rodando localmente (`pnpm dev` / servidores de desenvolvimento).
- Abrir a **mesma nota** em 3 abas ou janelas diferentes do navegador (usar perfis/janelas anônimas distintas se quiser simular `localStorage` separado por usuário).

## Cenários de verificação

- [ ] **3 abas na mesma nota:**
  - Posicionar o cursor em linhas diferentes em cada aba.
  - Confirmar que cada aba exibe **2 cursores remotos** (não exibe um cursor remoto duplicado para si mesma).
- [ ] **Cores e nomes distintos:**
  - Confirmar que cada cursor remoto tem nome placeholder (`Anônimo XXXX`) e cor distinta (quando os IDs não colidirem na paleta de 10 cores).
- [ ] **Tema claro e tema escuro:**
  - Alternar entre tema claro e escuro nas configurações/header.
  - Confirmar legibilidade e contraste do cursor (linha fina de 2px), do label em pílula (texto branco sobre a cor do usuário) e da seleção remota nos dois temas.
  - Confirmar que o label na **1ª linha** do editor não fica cortado e não atrapalha a leitura do texto digitado.
- [ ] **Seleção de texto:**
  - Selecionar um trecho de texto (uma linha e múltiplas linhas) em uma aba.
  - Confirmar que a seleção aparece nas outras abas com a cor clara (`colorLight`) correspondente ao usuário.
- [ ] **Fechar aba (saída limpa):**
  - Fechar uma das abas.
  - Confirmar que o cursor e o label daquela aba somem imediatamente nas outras 2 abas.
- [ ] **Recarregar aba:**
  - Recarregar uma aba (`F5` / `Cmd+R`).
  - Confirmar que o cursor antigo some na saída (`pagehide`/`beforeunload`) e reaparece com o mesmo ID/cor após reconectar.
- [ ] **Desligar a rede no DevTools (queda abrupta):**
  - Em uma aba, abrir DevTools → Network → **Offline** (ou fechar a aba sem rede).
  - Cronometrar quanto tempo leva até o cursor sumir nas outras abas (esperado pelo `y-protocols/awareness`: ~30–33 s, ou até o servidor detectar o fechamento do socket).
