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

## Execução local

1. Instale o Mininet e o Python 3 no Linux. O backend é local, fica vinculado a `127.0.0.1` e roda **sem** root: o que exige root (executar o Mininet e abrir os terminais dos nós) fica com um agente que o `npm run dev` inicia automaticamente (passo 3).

2. Configure e inicie a API:

  ```sh
  cd mininet-web-backend
  cp .env.example .env
  npm install
  npm run db:deploy
  npm run db:seed     # opcional: usuários demo e aluno (senha: senha-de-desenvolvimento)
  npm run dev
  ```

  <!-- A primeira migration cria o SQLite em `mininet-web-backend/prisma/dev.db`. Mantenha o `.env` fora do Git e substitua `JWT_SECRET` por um segredo aleatório local.

  Crie sua conta pelo botão **Entrar** na interface. Projetos, usuários, revisões de configuração e logs de auditoria são persistidos no banco. Cada usuário só pode acessar os próprios projetos. O arquivo `mininet-web-backend/topo.py` é gerado a cada inicialização a partir da configuração validada.

  Não exponha esta API à rede: ela controla recursos Mininet da máquina local.

<!-- 3. Sirva o conteúdo de `mininet-web-frontend` por HTTP (por exemplo, com a extensão Live Server do VS Code) e abra a página. O Live Server padrão (`localhost:5500`) já está permitido no `.env.example`. --> 

3. O `npm run dev` também sobe o **agente root**, que executa o Mininet e abre os terminais dos nós (o backend em si roda sem root). Antes de iniciar o backend, o `sudo` pode pedir sua senha nesse mesmo terminal; o agente então roda em segundo plano, seu log aparece com o prefixo `[agente]` e ele termina sozinho, derrubando a rede, quando você encerra o `npm run dev` com `Ctrl+C`.

  O agente escuta em `/run/mininet-web/agent.sock` (diretório `0700`, socket `0600`, ambos do seu usuário) e só aceita conexões do usuário que o iniciou. Enquanto ele roda, processos desse usuário conseguem executar topologias e abrir shells root.

  Para rodar só a API, sem o agente, use `npm run dev:api`; para rodar o agente à parte, em primeiro plano, `npm run agent`.

4. Para verificar o backend:

  ```sh
  cd mininet-web-backend
  npm test
  npm run typecheck
  ```

  A documentação interativa fica em <http://127.0.0.1:3000/api/docs>. O arquivo `mininet-web-backend/requests.http` tem exemplos de todas as rotas (extensão REST Client do VS Code).

## Executar a rede e acessar os terminais

1. Monte a topologia no editor ou abra um arquivo em **File > Open...** (`.json` ou um `topo.py` gerado pelo Mininet-WEB) e salve em um projeto.
2. Com o backend iniciado por `npm run dev`, **Run > Start Topology** gera o `mininet-web-backend/topo.py` e o agente o executa como root.
3. Quando o Mininet termina de provisionar a rede, o cabeçalho mostra **Running** e cada nó ganha um ponto verde.
4. Clique em um nó para abrir o terminal dele: um shell `root` no namespace do nó (equivale a `mnexec -a <pid> bash`). Vários terminais ficam em abas na janela flutuante.
5. Enquanto a rede roda, o diagrama fica somente leitura. **Run > Stop Topology** derruba a rede (`net.stop()`) e fecha os terminais. Se o backend cair ou o agente for encerrado, a rede também é derrubada.

## Redes e roteadores

O endereçamento é automático e derivado do desenho; o painel **Networks** e as cores do diagrama mostram o resultado.

- **O roteador separa redes.** Tirando os roteadores, cada grupo de hosts e switches ligados entre si é uma rede e recebe `10.0.N.0/24`. Um enlace direto entre dois roteadores (ou entre roteador e NAT) é uma rede de trânsito ponto a ponto `/30` em `172.16.0.0/16` (linha tracejada), fora da faixa `10.x` das redes locais.
- **Endereços:** numa rede, os roteadores ficam com `.1`, `.2`…, e os hosts começam em `.10`. O gateway de cada host é o primeiro roteador da rede dele. Uma rede sem roteador recebe endereços, mas fica isolada.
- **Roteamento:** cada roteador é um `LinuxRouter` (encaminhamento IP ligado, como no exemplo `linuxrouter.py` do Mininet). Para as redes que não estão ligadas a ele, o Mininet-WEB calcula o próximo salto pelo menor caminho entre roteadores e instala rotas estáticas (`ip route add`).
- **Internet (NAT):** ligue um nó NAT a um roteador ou a um switch. Os roteadores ganham uma rota padrão em direção ao NAT mais próximo, e, numa rede sem roteador, o NAT é o gateway dos hosts. O NAT do Mininet-WEB fica no próprio namespace e sai pela máquina por um par veth (`mnweb-nat1`, rede `172.16.255.0/30`). Na máquina, ele só cria esse veth e três regras de iptables marcadas com o comentário `mininet-web` (aceitar o tráfego do veth e mascarar o IP do NAT), e liga o `ip_forward` se estiver desligado. Tudo isso é desfeito ao parar a rede. Os nós recebem um `resolv.conf` próprio com os servidores DNS reais da máquina, porque o `127.0.0.53` do systemd-resolved não existe dentro dos namespaces. Para conferir na máquina: `sudo iptables -S FORWARD | grep mininet-web`.
- **Pingall:** com a rede no ar, **Pingall Test** (ou **Run > Pingall Test**) faz cada dispositivo com IP (hosts, roteadores e NAT) pingar todos os outros, como o `pingall` do Mininet. Cada um ganha uma carta: **verde piscando** se alcançou todos, **amarela** se deixou de alcançar algum dispositivo que os outros alcançam, e **vermelha** se não alcançou ninguém ou se ninguém o alcançou. Assim, um host caído fica vermelho sem deixar os outros amarelos. Passe o mouse na carta para ver quem não respondeu. Switches não têm IP e ficam de fora.
- O `topo.py` exportado (**File > Export topo.py**) é o mesmo que o Mininet-WEB executa, e pode ser rodado à parte com `sudo python3 topo.py`, que abre o CLI do Mininet.

