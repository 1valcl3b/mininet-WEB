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

1. Instale o Mininet e o Python 3 no Linux. O backend é local, fica vinculado a `127.0.0.1` e pede autorização `sudo` no terminal quando uma topologia for iniciada.

2. Configure e inicie a API:

  ```sh
  cd mininet-web-backend
  cp .env.example .env
  npm install
  npm run db:deploy
  npm run dev
  ```

  <!-- A primeira migration cria o SQLite em `mininet-web-backend/prisma/dev.db`. Mantenha o `.env` fora do Git e substitua `JWT_SECRET` por um segredo aleatório local.

  Crie sua conta pelo botão **Entrar** na interface. Projetos, usuários, revisões de configuração e logs de auditoria são persistidos no banco. Cada usuário só pode acessar os próprios projetos. O arquivo `mininet-web-backend/topo.py` é gerado a cada inicialização a partir da configuração validada.

  Ao iniciar uma topologia, o backend pede a senha `sudo` nesse terminal, não no navegador. **Stop Topology** envia um sinal de interrupção e chama `net.stop()`. Não exponha esta API à rede: ela controla recursos Mininet da máquina local.

<!-- 3. Sirva o conteúdo de `mininet-web-frontend` por HTTP (por exemplo, com a extensão Live Server do VS Code) e abra a página. O Live Server padrão (`localhost:5500`) já está permitido no `.env.example`. --> -->

4. Para verificar o backend:

  ```sh
  cd mininet-web-backend
  npm test
  npm run typecheck
  ```

  A documentação interativa fica em <http://127.0.0.1:3000/api/docs>.

