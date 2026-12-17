# Invicta — extensão fina v1.2.0 (Brave/Chrome)

Instale **uma vez**. Comandos e regras vêm do servidor Invicta como dado versionado; correção de rótulo/seletor chega por deploy, sem baixar ZIP de novo. Sem API oficial, sem pedir/guardar senha do CV, sem código remoto executável (MV3) e sem cliente fictício.

## Instalar / migrar da v1.1.x

1. Descompacte o ZIP v1.2.0.
2. Em `brave://extensions` (ou `chrome://extensions`): se já tinha a extensão, substitua a pasta e clique em **Recarregar**; senão, ative **Modo do desenvolvedor** → **Carregar sem compactação** → selecione a pasta.
3. Clique no ícone do Invicta → **Configurar acesso Invicta**: cole a URL pública do Invicta e seu código de pareamento individual. Salve.
4. Abra o CV, faça login normalmente e clique em **Conectar e sincronizar**. A mensagem mostra a versão das regras recebidas.

## Comando Luiz #27592

No popup, **Executar comando Luiz #27592**: o servidor cria o comando (Em Atendimento + tarefa hoje às 20h), a extensão executa na ficha usando sua sessão logada e confirma etapa, tarefa e vencimento. Se a página recarregar no meio, clique de novo: comando e tarefa são idempotentes, não duplicam. Se der erro, copie a mensagem exata do popup.

## O que ela faz sozinha

A cada 1 minuto, com o navegador aberto: heartbeat, busca regras novas, sincroniza leads do CV, executa fila/comandos só do seu pareamento e confirma sucesso ou falha no servidor. Registrar no Invicta não segura o lead — só a confirmação após reler a FAC conta.
