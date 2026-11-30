# Memorial Park 3D lot website — PHP + Apache container (works on Render, Railway, Fly.io, any Docker host)
FROM php:8.3-apache

# Apache: allow .htaccess protection, open lcem.html as the home page, listen on the port the host gives us
RUN a2enmod headers \
 && sed -ri 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf \
 && printf 'DirectoryIndex lcem.html index.html index.php\nServerName localhost\n' > /etc/apache2/conf-enabled/lcem.conf \
 && sed -ri 's/^Listen 80$/Listen ${PORT}/' /etc/apache2/ports.conf \
 && sed -ri 's/<VirtualHost \*:80>/<VirtualHost *:${PORT}>/' /etc/apache2/sites-available/000-default.conf \
 && printf 'upload_max_filesize=16M\npost_max_size=20M\nexpose_php=Off\n' > /usr/local/etc/php/conf.d/lcem.ini

# Render sets PORT at runtime (default 10000)
ENV PORT=10000

COPY lcem.html /var/www/html/
COPY datafile/ /var/www/html/datafile/
COPY docker-start.sh /usr/local/bin/docker-start.sh

RUN chmod +x /usr/local/bin/docker-start.sh \
 && chown -R www-data:www-data /var/www/html/datafile/data /var/www/html/datafile/uploads \
 && chmod 775 /var/www/html/datafile/data /var/www/html/datafile/uploads

EXPOSE 10000
CMD ["docker-start.sh"]
