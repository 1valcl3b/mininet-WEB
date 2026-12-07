# O front-end é só arquivo estático (HTML, CSS e módulos JS): o nginx serve.
# Quem chama a API é o JavaScript no navegador, em http://127.0.0.1:3000/api.
FROM nginx:1.29-alpine

COPY . /usr/share/nginx/html

EXPOSE 80
