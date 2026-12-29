import type { DockerContainer, DockerImage, DockerNetwork, DockerOp, DockerStack, DockerVolume } from '../../shared/protocol';
import type { Net } from '../net';
import { h } from './dom';
import { confirmDialog } from './prompt';
import { openDockerLogs } from './docker-logs';
import { containerTone } from './docker-status';

function act(net: Net, op: DockerOp, id?: string, ref?: string) {
  net.send({ t: 'docker.act', op, id, ref });
}

function btn(label: string, run: () => void, danger = false) {
  return h('button.btn', { type: 'button', class: danger ? 'danger' : '', onclick: run }, label);
}

export function containerRow(net: Net, c: DockerContainer): HTMLElement {
  const tone = containerTone(c);
  const running = c.state === 'running';
  const paused = c.state === 'paused';
  return h(
    'li.docker-row',
    {},
    h('span.docker-dot', { class: tone, title: c.state }),
    h('div.docker-main', {}, h('div.docker-title', {}, c.name), h('div.docker-meta', {}, [c.image, c.status, c.ports].filter(Boolean).join(' · '))),
    h(
      'div.docker-actions',
      {},
      running ? btn('Stop', () => act(net, 'container.stop', c.id)) : paused ? btn('Unpause', () => act(net, 'container.unpause', c.id)) : btn('Start', () => act(net, 'container.start', c.id)),
      running ? btn('Pause', () => act(net, 'container.pause', c.id)) : null,
      btn('Restart', () => act(net, 'container.restart', c.id)),
      btn('Logs', () => openDockerLogs(net, c.id, c.name)),
      btn('Remove', () => confirmDialog(`Remove ${c.name}?`, 'The container is stopped and deleted. Its image stays.', 'Remove', () => act(net, 'container.rm', c.id)), true),
    ),
  );
}

export function imageRow(net: Net, img: DockerImage): HTMLElement {
  const name = img.repo === '<none>' ? img.id.slice(0, 12) : `${img.repo}:${img.tag}`;
  return h(
    'li.docker-row',
    {},
    h('div.docker-main', {}, h('div.docker-title', {}, name), h('div.docker-meta', {}, [img.id.slice(0, 12), img.size, img.created].filter(Boolean).join(' · '))),
    h('div.docker-actions', {}, btn('Remove', () => confirmDialog(`Remove ${name}?`, 'Containers still using this image keep it until they are removed too.', 'Remove', () => act(net, 'image.rm', img.id)), true)),
  );
}

export function volumeRow(net: Net, v: DockerVolume): HTMLElement {
  return h(
    'li.docker-row',
    {},
    h('div.docker-main', {}, h('div.docker-title', {}, v.name), h('div.docker-meta', {}, [v.driver, v.mount].filter(Boolean).join(' · '))),
    h('div.docker-actions', {}, btn('Remove', () => confirmDialog(`Remove volume ${v.name}?`, 'The data in it is deleted. A volume a container still uses won’t go.', 'Remove', () => act(net, 'volume.rm', v.name)), true)),
  );
}

export function networkRow(n: DockerNetwork): HTMLElement {
  return h('li.docker-row', {}, h('div.docker-main', {}, h('div.docker-title', {}, n.name), h('div.docker-meta', {}, [n.driver, n.scope, n.id.slice(0, 12)].filter(Boolean).join(' · '))));
}

export function stackRow(net: Net, s: DockerStack): HTMLElement {
  const up = /running/i.test(s.status);
  return h(
    'li.docker-row',
    {},
    h('span.docker-dot', { class: up ? 'good' : 'muted', title: s.status }),
    h('div.docker-main', {}, h('div.docker-title', {}, s.name), h('div.docker-meta', {}, [s.status, s.files].filter(Boolean).join(' · '))),
    h(
      'div.docker-actions',
      {},
      up ? btn('Down', () => confirmDialog(`Stop Compose ${s.name}?`, 'Its containers stop and are removed. Volumes stay.', 'Down', () => act(net, 'stack.down', s.name)), true) : btn('Up', () => act(net, 'stack.up', s.name)),
      btn('Restart', () => act(net, 'stack.restart', s.name)),
    ),
  );
}
