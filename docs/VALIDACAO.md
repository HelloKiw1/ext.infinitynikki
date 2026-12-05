# Validação

Executada em 27/11/2026, com Node.js 24 e Chromium em perfil isolado.

Versão 1.3.1: `npm test`: **57 testes passaram**, sem falhas, incluindo retomada automática por excesso de tentativas, telas separadas, progresso e resultados visíveis, relatório com motivo específico, captura de avisos breves, intervalo fixo, reinício completo, fila única e leitura de imagem em Chromium isolado.

- Duas respostas consecutivas de excesso de tentativas, em português e inglês, geram duas esperas de pelo menos dez segundos antes de repetir o mesmo código, com o popup fechado. O código seguinte só é enviado após a confirmação do primeiro e mais cinco segundos.
- A contagem regressiva fica visível na Fila e a mensagem deixa de exigir continuação manual. Pausar ou reiniciar durante a espera remove a retomada; os testes aguardam mais dez segundos e confirmam que nenhum envio atrasado ocorre.

- Códigos, Fila e Conta são telas separadas. Iniciar e continuar um resgate abrem a Fila; a entrada e os campos da conta ficam ocultos nessa tela.
- Fila em andamento, pausada e concluída mostram porcentagem, contagem e resultados sem um painel de expansão. Os botões de continuar e salvar relatório têm o mesmo estilo.
- Uma fila antiga com 30 códigos, 11 concluídos, mostra 37%, distingue cinco expirados e mantém a rolagem da lista durante atualizações. Em 440 × 600 pixels, os controles e a lista cabem na tela pausada avaliada.
- `1121LIVESTREAM` recebe “Código expirou.” em um aviso de apenas 1 ms, pausa sem enviar o próximo código e exporta “Expirado” com a resposta original. O relatório baixado foi lido no teste.
- Resultados antigos recuperam “Expirado” e “Inválido” pela mensagem salva, sem reescrever a fila. Uma sessão expirada continua sendo login, e uma resposta desconhecida não vira sucesso.
- Relatório separa resposta do site e observação local. Um registro antigo de envio interrompido não é apresentado como resposta oficial.

- Separação de códigos, remoção de duplicados e preservação de maiúsculas, minúsculas e símbolos.
- Mensagens desconhecidas não são tratadas como sucesso.
- Classificação dos retornos oficiais em português e inglês.
- Seleção de América/Loivissa, envio sequencial e continuidade com o popup fechado.
- A fila usa uma única aba mesmo quando há outra página de resgate aberta; nenhum envio ocorre na página extra e nenhuma aba adicional é criada.
- Cada envio começa após a resposta anterior e cinco segundos de intervalo, mesmo com preferência antiga de trinta segundos. A escolha de intervalo e a opção de várias abas não existem na interface.
- Servidor, personagem e lista são preservados ao alternar as abas e reabrir o popup.
- Reiniciar tudo limpa imagem, OCR, lista, resultados e preferências; repetir o reinício conserva a etapa inicial limpa.
- Reinício durante um envio registra a resposta atual, impede o próximo e conclui com o popup fechado. A fila não reaparece ao reabrir.
- Reinício durante OCR remove a prévia e os trechos anteriores, cancela a leitura e permite reconhecer outra imagem.
- Reinício interrompido libera uma nova tentativa; uma aba sem confirmar a parada não perde silenciosamente sua fila ativa.
- A atualização da versão paralela preserva resultados confirmados e rascunho; preparações não enviadas voltam a pendentes e envios interrompidos ficam sem confirmação.
- Relatórios concluídos são preservados, filas sequenciais existentes não são reescritas e a migração não se repete.
- Pausa para login e resultado desconhecido. Excesso de tentativas mantém a fila em espera e tenta novamente após dez segundos, sem pular o código.
- Pausa durante o envio registra o resultado atual; recarregar a aba não repete o código.
- Personagem indisponível impede o envio.
- OCR local em documento separado, fechamento/reabertura do popup e edição do resultado.
- Ao iniciar a leitura, abas, seletor e opções são recolhidos; o progresso permanece visível. O estado persiste ao reabrir o popup.
- Antes de selecionar a imagem, apenas a entrada fica visível; selecionar o arquivo revela as opções de leitura. Códigos e resgate aparecem após a leitura; servidor e personagem ficam na aba Conta.
- A entrada de códigos mantém os resultados em uma aba própria, sem apagá-los. O modo Escrita recupera a lista salva; a aba Fila permite voltar ao acompanhamento enquanto outra imagem é preparada.
- “Trocar imagem” restaura a entrada sem apagar códigos editados; falhas de leitura restauram os controles automaticamente.
- Recuperação do estado antigo preso em “Preparando a leitura…”, preservando rascunho e fila.
- Falha na criação ou comunicação com o leitor libera uma nova tentativa.
- Documento do leitor sem resposta é recriado antes de receber uma imagem.
- Falta de confirmação de início e tempo máximo de leitura são tratados como erro.
- Leitor encerrado ou reiniciado não pode devolver resultados antigos sobre uma nova tarefa.
- Falha simulada no módulo de leitura e uso do botão Reiniciar leitura verificados no navegador.
- Recortes de colunas com linhas próximas contêm uma única faixa de texto, preservando pontos e partes inferiores das letras.
- Consenso de leituras preserva maiúsculas e símbolos; uma leitura isolada com confiança alta não vence duas leituras iguais.
- Leituras vazias, baixa confiança e alternativas divergentes sinalizam revisão.
- Recortes e alternativas persistem após reabrir o popup; a lista continua editável.
- O JPEG original e a lista confirmada pelo usuário são um teste de regressão: 30 códigos completos, popup fechado e nenhuma requisição externa.
- Letras maiúsculas reais e formatos diferentes de códigos são preservados em imagem com fonte Verdana.
- Correções exigem concordância entre duas leituras do recorte; evidência fraca, caixas sobrepostas e alterações nas letras vizinhas são recusadas.
- A comparação distingue caixa, substituição, inserção e exclusão; uma entrada ausente ou duplicada não desloca a comparação das demais.
- A captura real de mensagem escura (179 × 35 pixels) é reconhecida sem selecionar colunas e sem incluir o horário como código.
- Um parágrafo é preservado no painel de texto, sem transformar suas palavras comuns em códigos; o texto continua disponível após recarregar o popup.
- Texto e código em blocos espalhados são reconhecidos em modo automático.
- A limpeza de pontuação fica restrita ao OCR: pontos internos e símbolos válidos são preservados; horários não viram códigos.

`npm run check`: Manifest V3, permissões, sintaxe e arquivos locais do OCR conferidos. `git diff --check`: sem erros.

## Imagem de referência

O JPEG original `codigo.jpeg` (674 × 455 pixels) foi comparado à transcrição correta confirmada pelo usuário, distinguindo maiúsculas de minúsculas. A versão 1.0.1 acertou **15/30 códigos completos**; a versão 1.0.2 acertou **25/30 (83,33%)**; a versão 1.0.3 acertou **30/30 (100%)**, com os **362 caracteres corretos**. O resultado foi verificado com três colunas explícitas e no modo automático. A leitura terminou com o popup fechado, sem requisições externas observadas.

Os cinco códigos errados da versão 1.0.2 continham seis caracteres incorretos: quatro trocas de maiúsculas/minúsculas e duas substituições. As correções da versão 1.0.3 foram:

| Trecho | Leitura anterior | Leitura conferida |
| --- | --- | --- |
| 3 | `NAtWdfAKVK7A` | `nAtWdfAKVK7A` |
| 18 | `nAtWcbRESVW2` | `nAtWcbRE9vW2` |
| 22 | `nAtWTOr64DW4` | `nAtWT9r64DW4` |
| 25 | `NAtWHQY9Y2Fm` | `nAtWHQY9Y2Fm` |
| 30 | `NAtWYfN72XkC` | `nAtWYfN72XkC` |

O modelo ainda informa confiança média de 60% na leitura inicial; isso não representa percentual de códigos corretos. A imagem e a transcrição correta ficam em `tests/fixtures/`, apenas para avaliação. O comando `npm run test:ocr -- tests/fixtures/codes-reference.jpeg 0 --compare tests/fixtures/codes-reference.txt` gera `artifacts/ocr-comparison.json`, com acurácia por código, erros por caractere, confusões e alterações feitas pela releitura. Não há garantia de transcrição perfeita em outras imagens nem validação dos códigos no servidor do jogo.

## Outras imagens

Foram criadas duas imagens adicionais, com códigos em formatos diferentes, e comparadas as versões 1.0.2 e 1.0.3 sobre os mesmos arquivos. A versão antiga foi executada a partir de seu ZIP preservado. Ambas rodaram sem requisições externas e com o popup fechado.

| Imagem | Códigos 1.0.2 → 1.0.3 | Caracteres errados 1.0.2 → 1.0.3 |
| --- | --- | --- |
| JPEG original, 30 códigos | 25/30 → 30/30 | 6 → 0, de 362 |
| Arial 28 px, 6 códigos | 5/6 → 6/6 | 1 → 0, de 61 |
| Verdana 32 px, 6 códigos | 5/6 → 5/6 | 2 → 1, de 71 |

Na imagem Verdana, `nAtWdfAKVK7A` ainda foi lido como `nAtWAfAKVK7A`; o trecho permanece sinalizado para revisão. A troca inicial `N/n` foi corrigida. O código com `N` maiúsculo real foi mantido. Na imagem Arial, `SAVES9B8` foi corrigido para `SAVE59B8` por verificação isolada do caractere. Os resultados completos ficam em `artifacts/ocr-before-after.json`.

## Escopo

Os testes de envio usam uma reprodução dos controles observados nos arquivos públicos do site oficial, com respostas simuladas. Não houve autenticação nem envio de códigos reais à conta. Mudanças futuras do site podem exigir ajustes.

## Leitura geral da versão 1.0.4

O leitor executa duas leituras da imagem inteira, com segmentação automática de página e de texto esparso. Essas leituras não restringem os caracteres ao alfabeto de códigos. O texto da leitura com maior confiança fica em **Ver texto reconhecido**, independentemente da identificação de um código. A análise de trechos e caracteres permanece disponível para refinar listas de códigos; as colunas são um ajuste opcional.

A imagem de mensagem escura fornecida pelo usuário retornava zero códigos na versão 1.0.3. A detecção procurava letras escuras em fundo claro; além disso, o OCR acrescentava um ponto depois de `NIKKISEASTORYBOOK`, fazendo o filtro rejeitar a entrada inteira. A versão 1.0.4 normaliza imagens predominantemente escuras e remove esse tipo de pontuação terminal apenas no caminho de OCR. A captura passa a retornar exatamente `NIKKISEASTORYBOOK`; o horário fica no texto extraído.

Os testes adicionais cobrem um parágrafo comum e blocos de texto espalhados na imagem. Texto reconhecido sem código é apresentado como resultado de leitura, com a lista de resgate vazia. A heurística de seleção de candidatos não é uma compreensão semântica do texto; o painel completo permite copiar manualmente o que interessar.

## Verificação da versão 1.0.3

Depois da comparação inicial, o leitor usa as posições dos caracteres para investigar letras suspeitas em trechos duvidosos. Distingue alturas de maiúsculas/minúsculas e verifica se as caixas se sobrepõem. Trocas entre letras e números exigem duas leituras isoladas concordantes, com confiança alta e pertencentes a um grupo de caracteres visualmente confundíveis. Alterações de caixa exigem releitura com letras vizinhas, em cinza e preto e branco; os vizinhos devem permanecer idênticos. A confiança do próprio caractere permite avaliar um `v` correto mesmo quando a confiança média do recorte é menor. A leitura anterior e os seis ajustes ficam disponíveis para conferência.

A decodificação usa `createImageBitmap`, que funciona no documento oculto de OCR sem aguardar a renderização de um elemento de imagem. A referência correta não é consultada em nenhuma etapa do reconhecimento.

## Histórico da leitura 1.0.2

O OCR usa Tesseract.js 6.0.1 com o modelo inglês `tessdata_best`. A detecção de linhas ocorre antes do aumento da imagem, sem contraste agressivo. Os cortes verticais usam os espaços entre linhas para preservar pontos e partes inferiores de letras, e recebem uma borda branca limpa. São comparadas três leituras: cinza e preto e branco como linha, e cinza ampliado como palavra isolada. O consenso considera códigos completos, preservando maiúsculas e símbolos, com desempate pela confiança. Não há substituição automática de prefixos ou caracteres ambíguos. Alternativas divergentes e baixa confiança aparecem na conferência, acompanhadas do recorte, inclusive depois de reabrir o popup.

## Correção da versão 1.0.1

A versão anterior podia salvar o estado “Preparando a leitura…” e mantê-lo em andamento quando o documento de OCR não recebia a imagem. Isso também mantinha o botão de leitura desabilitado. A versão 1.0.1 verifica se o leitor respondeu antes de despachar a imagem, transforma falhas em mensagens visíveis, recupera registros antigos interrompidos e oferece Reiniciar leitura. O popup verifica periodicamente se a leitura foi interrompida. O modelo de OCR e a necessidade de revisar caracteres permanecem os mesmos.
