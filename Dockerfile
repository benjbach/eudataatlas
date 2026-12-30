FROM nginx:alpine
COPY index.html /usr/share/nginx/html/
COPY static/ /usr/share/nginx/html/static/
COPY docs/ /usr/share/nginx/html/docs/
COPY data/ /usr/share/nginx/html/data/
