# PPI clinician study app (study-only build of risk-prediction, see README.md); built from the smart-apps root:
#   docker build -t nexus.srdc.com.tr:18445/stage/smart-apps:study -f docker/ppi-study/Dockerfile .
FROM nginx:1.27

COPY docker/ppi-study/nginx.conf /etc/nginx/conf.d/default.conf
COPY dist/ppi-study/browser /usr/share/nginx/html/study
