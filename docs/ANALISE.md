# Análise antes da implementação

Data: 23/11/2026.

## Fontes consultadas

- [Página oficial de resgate](https://infinitynikki.infoldgames.com/proj/redeem_code.html), HTML e arquivos públicos de formulário e estilos referenciados pela própria página.
- [Página inicial oficial](https://infinitynikki.infoldgames.com/en/home), HTML e CSS do carregamento.
- [Instruções oficiais dentro do jogo](https://infinitynikki.infoldgames.com/en/news/249).
- [Tesseract.js: instalação local](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md).
- [Chrome: WebAssembly no Manifest V3](https://developer.chrome.com/docs/extensions/whats-new).
- As duas imagens locais indicadas: lista de três colunas com 30 códigos e captura do formulário em português.

## Fluxo observado no código público oficial

O resgate exige sessão Infold e personagem vinculado. A página carrega os servidores e personagens da conta. O formulário utiliza seletores próprios (`.service-select`, `.select-trigger`, `.option-item`), um campo React controlado (`input.redeem-input`) e o botão `.sure-redeem-btn.active`.

A própria página assina e envia as solicitações com o destinatário escolhido; a extensão opera os controles do formulário, sem copiar chaves nem implementar uma API privada.

O sucesso abre `.redeem-success-modal`; recusas aparecem em `.msg-toast .msg-text`. Os textos oficiais incluem já resgatado, expirado, inválido, limite atingido, ainda não disponível e requisitos não atingidos. Há respostas de sessão expirada e excesso de tentativas. A implementação registra a resposta visível, aguarda entre envios e pausa quando falta confirmação.

As regras dizem que as recompensas chegam pelo correio do jogo, que cada código tem condições e validade, e que o resgate não pode ser desfeito. O destinatário é conferido antes de cada envio.

## Análise visual

A referência usa pergaminho claro, texto marrom, campos cinza quente arredondados e ornamentos dourados sobre uma paisagem. O popup mantém essa paleta e contornos delicados. O favicon oficial foi convertido em PNG nos tamanhos exigidos pelo Chrome. O GIF foi identificado na regra exata `style_loadingGif__FjdkC` e incluído nos progressos.

A lista possui 30 entradas em três colunas. Os códigos misturam maiúsculas, minúsculas e números: não devem ser convertidos para maiúsculas nem corrigidos silenciosamente. A leitura permite dividir em colunas, ampliar e aumentar contraste. O texto permanece editável antes de iniciar.

## Limites da inspeção

O controle da janela do Chrome foi encerrado pela ferramenta por não conseguir confirmar a URL com confiança. A análise continuou pelos arquivos públicos oficiais e pelas duas imagens, sem interação adicional com a conta. Não houve autenticação nem resgate real. Os testes posteriores usam um perfil Chromium separado e uma reprodução do formulário, sem cookies pessoais.
