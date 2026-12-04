FROM nginx:1.27-alpine

# Copy custom nginx configuration
COPY nginx.conf /etc/nginx/nginx.conf
COPY security-headers.conf /etc/nginx/security-headers.conf
COPY access-format.conf /etc/nginx/access-format.conf

# Expose port 80
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
