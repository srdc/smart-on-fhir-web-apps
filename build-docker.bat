@echo off
rem ng-smart-on-fhir comes from npm (npm ci first); link a local build of it only while changing the library
rem call npm run build -- cds-hooks
rem call npm run build -- ui-components
rem call npm run build -- common
call npm run build -- qrisk2 --configuration production --base-href /qrisk/ --deploy-url /qrisk/
call npm run build -- qrisk3 --configuration production --base-href /qrisk3/ --deploy-url /qrisk3/
call npm run build -- advance --configuration production --base-href /advance/ --deploy-url /advance/
call npm run build -- acc_aha --configuration production --base-href /acc_aha/ --deploy-url /acc_aha/
call npm run build -- score --configuration production --base-href /score2/ --deploy-url /score2/
call npm run build -- shc-generator --configuration production --base-href /shc-generator/ --deploy-url /shc-generator/
call npm run build -- risk-prediction --configuration production --base-href /risk-prediction/ --deploy-url /risk-prediction/
call npm run build -- dashboard --configuration production --base-href / --deploy-url /
call npm run build -- demonstrator --configuration production --base-href /demonstrator/ --deploy-url /demonstrator/

docker build -t srdc/smart-apps -f ./docker/Dockerfile .
