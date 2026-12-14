# Environment parameters

`dev.json` and `prod.json` set the stage and leave both worker event sources disabled. The table name is always `brainarena-<Stage>-app` and is not a parameter. They do not contain a region, an account id, a user pool id, SMTP settings, or a push provider setting. `.github/workflows/deploy.yml` reads the matching file and passes only those three values. The workflow selects `us-east-1` and does not add SMTP or push provider parameters.
