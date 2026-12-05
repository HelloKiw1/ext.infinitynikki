# Infinity Nikki · Resgate de desejos

Extensão Chrome Manifest V3 em português para resgatar um ou vários códigos pelo [site oficial](https://infinitynikki.infoldgames.com/proj/redeem_code.html), por texto ou imagem.

![Interface da extensão](docs/popup.png)

- América e Loivissa preenchidos por padrão na aba Conta.
- OCR local de mensagens, linhas, parágrafos, blocos e listas; leitura automática sem precisar definir colunas. Inclui texto extraído para copiar e códigos editáveis com remoção de duplicados.
- Modelo inglês `tessdata_best`, comparação de leituras, verificação de caracteres suspeitos e conferência com recortes e alternativas.
- Fila sequencial em uma única aba, intervalo fixo de cinco segundos, pausa, continuação e relatório TXT.
- Reiniciar tudo: encerra a fila, cancela o OCR e limpa imagem, códigos, resultados e preferências locais.
- Resultado individual com a resposta do site: resgatado, já usado, expirado, inválido, indisponível, requisito ou limite não atendido e sem confirmação.
- Reutiliza a sessão do site e não armazena senhas.
- Favicon e GIF oficial de carregamento incluídos localmente.

## Instalar

Abra `chrome://extensions`, ative **Modo do desenvolvedor**, clique em **Carregar sem compactação** e selecione `dist/infinity-nikki` (ou a pasta extraída do ZIP que contém `manifest.json`). Recarregue a página de resgate se ela já estava aberta antes da instalação.

Consulte [o guia completo](docs/INSTALAR.md), a [análise das fontes e imagens](docs/ANALISE.md) e o [relatório de validação](docs/VALIDACAO.md).

**Versão 1.3.2:** corrige a conexão que podia manter o aviso “Aguarde a operação atual” sem liberar outra tentativa. O botão mostra “Conectando ao site…” e impede cliques repetidos durante a preparação. Mensagens sem resposta têm prazo limitado; abas com protocolo antigo pedem recarga, e uma fila recusada pela página deixa de aparecer como início bem-sucedido. Após substituir os arquivos, recarregue a extensão em `chrome://extensions` e a página de resgate com F5.

Ao receber excesso de tentativas, aguarda dez segundos e tenta o mesmo código automaticamente. Se o limite continuar, repete a espera, sem pular o código. A Fila mostra a contagem regressiva, que continua com o popup fechado. **Pausar fila** e **Reiniciar tudo** cancelam a retomada.

A interface mantém **Códigos**, **Fila** e **Conta** separados. Ao iniciar um resgate, abre a Fila com porcentagem, progresso e respostas por código, sem o formulário de entrada. Os botões de continuar, repetir e salvar relatório usam o mesmo estilo. A classificação diferencia códigos expirados de outros motivos e recupera essa distinção nos resultados antigos que conservaram a mensagem. A captura observa mudanças na página para registrar até avisos breves do site; respostas desconhecidas continuam exigindo conferência.

Em **Códigos**, o modo **Imagem** mostra primeiro a escolha do arquivo. As opções aparecem ao selecionar uma imagem; a lista e o botão de resgate aparecem após a leitura. **Trocar imagem** volta à entrada sem apagar a lista. O modo **Escrita** mantém o campo para colar códigos. **Fila** aparece quando existe uma fila e mantém seu resultado ao preparar outra lista. A aba **Conta** salva servidor e personagem automaticamente e reúne **Reiniciar tudo**; trocar de aba preserva a lista e a imagem. O reinício aguarda o envio atual e continua com o popup fechado. O intervalo continua fixo em cinco segundos.

Ao clicar em **Ler imagem**, as opções de entrada são recolhidas para destacar o progresso. Falhas de leitura reabrem os controles; o estado continua ao fechar e reabrir o popup.

O leitor reconhece texto em mensagens, linhas soltas, parágrafos e blocos sem exigir colunas. O painel **Ver texto reconhecido** permite copiar o texto, inclusive quando não há código de resgate. A captura escura de 179 × 35 pixels retorna `NIKKISEASTORYBOOK`, e a imagem de referência anterior mantém **30/30 códigos**.

## Desenvolver

Requer Node.js 20.11 ou posterior. Os arquivos necessários ao uso estão incluídos em `extension/`; instalar a extensão não exige npm nem conexão com CDNs de OCR.

```sh
npm ci
npm run build
npm run check
npm test
npm run test:ocr -- "caminho/da/imagem.jpg"
npm run test:ocr -- "caminho/da/imagem.jpg" --compare "codigos-conferidos.txt"
npm run test:ocr -- tests/fixtures/codes-reference.jpeg 0 --compare tests/fixtures/codes-reference.txt
```

Os testes usam Chromium separado com a extensão carregada e um formulário simulado. Não acessam a conta pessoal nem resgatam códigos reais. A suíte inclui o JPEG de referência e a transcrição confirmada em `tests/fixtures/`; esses arquivos não são incluídos na extensão. O teste de OCR também aceita outra imagem local explicitamente e salva a comparação por código e caractere em `artifacts/ocr-comparison.json`, ignorado pelo Git. O relatório distingue trocas de maiúsculas, substituições, inserções e exclusões, alinhando entradas ausentes para evitar erros em cascata. Se necessário, instale o navegador de teste com `npx playwright install chromium`.

Para gerar o ZIP no PowerShell após o build:

```powershell
Compress-Archive -Path dist/infinity-nikki/* -DestinationPath dist/infinity-nikki.zip -Force
```

## Comportamento e limites

Pode fechar o popup: o OCR roda em um documento separado e o resgate continua na aba do site. Mantenha essa aba aberta. A extensão envia um código, registra a resposta e aguarda cinco segundos antes de enviar outro. Preferências antigas de intervalo também passam a usar cinco segundos.

Ao pausar, a resposta do código atual ainda é registrada. Login expirado, resultado desconhecido e recarga da página pausam a fila. Excesso de tentativas gera uma espera automática de dez segundos antes de repetir o código; os demais envios mantêm cinco segundos entre respostas. Códigos sem confirmação não são repetidos automaticamente. **Continuar fila** segue os pendentes; **Repetir não confirmados** prepara uma nova tentativa explícita. **Salvar relatório** fica disponível na fila pausada ou concluída e exporta código, resultado específico, resposta do site e observação local em colunas separadas. Um aviso de sessão expirada não é tratado como código expirado.

Em **Imagem**, deixe **Leitura da imagem → Automática**. O leitor tenta identificar texto em toda a imagem, sem limitar o alfabeto a caracteres de códigos. O painel **Ver texto reconhecido** conserva esse resultado e reabre com o popup. As opções de colunas servem apenas como ajuste para listas. Textos comuns de parágrafos ficam no painel de texto; os candidatos a código são separados por uma heurística, que pode exigir revisão. Se houver texto sem código, a mensagem informa isso sem tratar a leitura como falha.

O OCR usa Tesseract.js 6.0.1 com o modelo inglês `tessdata_best`, executado localmente. Escolhe a leitura que mais se repete, com desempate pela confiança do modelo, e preserva alternativas divergentes. Em trechos duvidosos, confere caracteres isolados e o contexto das letras vizinhas em dois tratamentos da imagem. As alterações exigem leituras concordantes; trocas de caixa também consideram as alturas relativas e precisam preservar as letras vizinhas. Todas são sinalizadas para revisão. A lista de referência fica apenas nos testes; o leitor não conhece códigos esperados nem impõe prefixos. Concordância e confiança não garantem um código correto: revise a lista antes de enviar. A confiança do modelo não é percentual de acertos. As recompensas chegam pelo correio do jogo. Mudanças no HTML oficial podem exigir manutenção dos seletores.

Imagens predominantemente escuras são normalizadas antes de localizar o texto. Pontos espúrios no final de uma leitura não descartam o código, sem remover pontos internos ou alterar a análise do texto digitado manualmente. Horários como `14:04` e `14.04` são excluídos dos candidatos a código, mas continuam disponíveis no texto completo.

Preferências, rascunho e resultados ficam no armazenamento local. Imagens não são enviadas a serviços de OCR. A única permissão de site é `https://infinitynikki.infoldgames.com/*`; `offscreen` mantém a leitura local com o popup fechado. O projeto não contém credenciais.

Ferramenta independente. Veja [recursos e licenças](docs/THIRD_PARTY.md) antes de redistribuir.
