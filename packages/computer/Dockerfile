FROM node:22.23.5-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl wget git jq unzip zip procps less nano file sudo iptables \
    python3 python3-pip python3-venv ripgrep \
  && rm -rf /var/lib/apt/lists/*

RUN apt-get update && apt-get install -y --no-install-recommends \
    tigervnc-standalone-server xfwm4 xfdesktop4 xfce4-panel xfce4-settings xfce4-terminal thunar \
    dbus-x11 x11-utils x11-xserver-utils x11-xkb-utils xauth xdotool xclip scrot \
    fonts-liberation fonts-dejavu-core fonts-noto-cjk fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/*

RUN apt-get update && apt-get install -y --no-install-recommends chromium \
  && rm -rf /var/lib/apt/lists/*

RUN usermod --login agent --home /home/agent --move-home node && groupmod --new-name agent node \
  && install -d -o agent -g agent /run/runhall && install -d /var/lib/runhall
COPY image/sudoers /etc/sudoers.d/agent
COPY image/chromium.json /etc/chromium/policies/managed/runhall.json

WORKDIR /opt/runhall
COPY package.json ./
# npm reads development packages too, even without installing them, and does not know "catalog:" of pnpm.
RUN npm pkg delete devDependencies && npm install --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY image/entrypoint.sh image/end-marked.sh ./
COPY src ./src

EXPOSE 4400
ENTRYPOINT ["/opt/runhall/entrypoint.sh"]
