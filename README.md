# Mininet-WEB

<p align="center">
  <img src="images/mininet-web-logo.png" alt="Mininet-WEB" width="368">
</p>

## Sobre

O **Mininet-WEB** é uma aplicação web para criação e gerenciamento visual de topologias de redes utilizando o **Mininet**.

A proposta é fornecer uma interface gráfica e interativa para que o usuário possa construir topologias de rede por meio de componentes visuais, como hosts, switches, roteadores e controladores.

## Interface

<p align="center">
  <img src="images/interface_mininetweb.png" alt="Interface do Mininet-WEB">
</p>

Informações complementares podem ser obtidas em [Informações Adicionais](./docs/info.md).

## Instalação das dependências


1. Mininet e Open vSwitch:

   ```sh
   sudo apt update
   sudo apt install -y mininet openvswitch-switch python3
   sudo systemctl enable --now openvswitch-switch
   ```

2. Docker e Docker Compose:

   ```sh
   curl https://get.docker.com | sudo bash
   ```

   ```sh
   sudo chmod 777 /var/run/docker.sock
   ```


3. Clone o repositório:

   ```sh
   git clone https://github.com/1valcl3b/mininet-web.git
   cd mininet-web
   ```


## Como executar



1. Na raiz do repositório, suba a aplicação (O script vai pedir sua senha para iniciar o agente que executa o Mininet):

   ```sh
   ./mininet-web.sh up
   ```

2. Abra <http://127.0.0.1:8181>.
3. Para parar tudo:

   ```sh
   ./mininet-web.sh down
   ```

Outros comandos: `./mininet-web.sh status`, `./mininet-web.sh logs` e `./mininet-web.sh check` (só as verificações).

### Sem Docker (desenvolvimento)

1. Inicie o backend (o `sudo` pede sua senha para o agente):

   ```sh
   cd mininet-web-backend
   cp .env.example .env
   npm install
   npm run db:deploy
   npm run db:seed    # opcional: usuários demo e aluno, senha senha-de-desenvolvimento
   npm run dev
   ```

2. Sirva a pasta `mininet-web-frontend` com o Live Server do VS Code e abra a página (porta 5500).
3. Para parar, `Ctrl+C` no terminal do backend.

Testes: `npm test` na pasta `mininet-web-backend`. Documentação da API: <http://127.0.0.1:3000/api/docs>.



