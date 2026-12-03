# Mininet-WEB

<p align="center">
  <img src="images/mininet-web-logo.png" alt="Mininet-WEB" width="368">
</p>

## Sobre

O **Mininet-WEB** é uma aplicação web para criação e gerenciamento visual de topologias de redes utilizando o **Mininet**.

A proposta é fornecer uma interface gráfica e interativa para que o usuário possa construir topologias de rede por meio de componentes visuais, como hosts, switches, roteadores e controladores.

## Interface

<p align="center">
  <img src="images/mininet-web-interface.png" alt="Interface do Mininet-WEB">
</p>

Informações complementares podem ser obtidas em [Informações Adicionais](./docs/info.md).

## Execução local

1. Instale o Mininet e o Python 3 no Linux. A topologia é executada pelo backend local com privilégios de administrador.

2. No diretório `mininet-web-backend`, inicie a API em um terminal interativo:

  ```sh
  npm start
  ```

  Na primeira vez que clicar em **Start Topology**, o pedido de senha do `sudo` aparecerá nesse terminal, não no navegador. Digite a senha diretamente no terminal. O backend valida a autenticação e inicia o script gerado com `sudo -n python3 topo.py`.

  O arquivo `mininet-web-backend/topo.py` é recriado a cada inicialização a partir da topologia validada. O botão **Stop Topology** envia um sinal de interrupção, chama `net.stop()` e remove somente os bridges OVS criados pela topologia atual.

  O diagrama também é salvo automaticamente no armazenamento local do navegador e restaurado ao reabrir a aplicação. `sudo mn -c` é uma recuperação manual global: use somente quando nenhuma outra topologia Mininet estiver ativa, pois ele também pode remover recursos de outros experimentos.

  O catálogo de componentes fica em `mininet-web-backend/db.json` e é servido em `http://127.0.0.1:3000/components`.

3. Sirva o conteúdo de `mininet-web-frontend` por HTTP (por exemplo, com a extensão Live Server do VS Code) e abra a página servida. O frontend usa a API local para carregar os componentes e controlar a topologia.

