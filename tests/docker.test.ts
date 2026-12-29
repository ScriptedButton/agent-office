import test from 'node:test';
import assert from 'node:assert/strict';
import { Docker, type DockerExec, type DockerRun } from '../src/server/docker.js';
import { dockerError, dockerImageRef, dockerName, parseContainers, parseDisk, parseImages, parseStacks, parseVolumes } from '../src/server/docker/parse.js';
import { isDockerOp } from '../src/shared/protocol.js';
import { containerTone, runningCount } from '../src/client/ui/docker-status.js';

test('container, volume and image names from a browser are checked before they go on a command line', () => {
  assert.equal(dockerName('web'), 'web');
  assert.equal(dockerName('office_db-1'), 'office_db-1');
  assert.equal(dockerName('a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
  assert.equal(dockerName('sha256:' + 'a'.repeat(64)), 'sha256:' + 'a'.repeat(64));
  for (const bad of ['', '-rm', 'web;reboot', '../etc', 'a/b', 'web name', '$(id)', 12, null]) assert.equal(dockerName(bad), undefined, String(bad));
  assert.equal(dockerImageRef('nginx:alpine'), 'nginx:alpine');
  assert.equal(dockerImageRef('ghcr.io/org/app:1.2'), 'ghcr.io/org/app:1.2');
  assert.equal(dockerImageRef('nginx@sha256:' + 'b'.repeat(64)), 'nginx@sha256:' + 'b'.repeat(64));
  for (const bad of ['-nginx', 'nginx;id', 'nginx alpine', '../x']) assert.equal(dockerImageRef(bad), undefined, bad);
});

test('docker CLI JSON becomes the window’s lists', () => {
  const containers = parseContainers(
    '{"ID":"abc123def456","Names":"web","Image":"nginx:alpine","State":"running","Status":"Up 2 hours","Ports":"0.0.0.0:80->80/tcp","CreatedAt":"2026-01-01"}\n' +
      '{"ID":"fff","Names":"/db","Image":"postgres","State":"exited","Status":"Exited (0)","Ports":"","CreatedAt":""}\nnot json\n',
  );
  assert.deepEqual(
    containers.map((c) => [c.name, c.state, c.image]),
    [
      ['web', 'running', 'nginx:alpine'],
      ['db', 'exited', 'postgres'],
    ],
  );
  assert.equal(parseImages('{"ID":"sha256:abc","Repository":"nginx","Tag":"alpine","Size":"12MB","CreatedSince":"2 days ago"}')[0].repo, 'nginx');
  assert.equal(parseVolumes('{"Name":"data","Driver":"local","Mountpoint":"/var/lib/docker/volumes/data"}')[0].name, 'data');
  assert.deepEqual(parseStacks('[{"Name":"office","Status":"running(2)","ConfigFiles":"/srv/compose.yml"}]'), [{ name: 'office', status: 'running(2)', files: '/srv/compose.yml' }]);
  assert.deepEqual(parseDisk('[{"Type":"Images","Size":"1.2GB"},{"Type":"Containers","Size":"3MB"},{"Type":"Local Volumes","Size":"4MB"},{"Type":"Build Cache","Size":"0B"}]'), {
    images: '1.2GB',
    containers: '3MB',
    volumes: '4MB',
    cache: '0B',
  });
  assert.equal(parseDisk('{"Type":"Images","Size":"2GB"}\n{"Type":"Local Volumes","Size":"48MB"}\n')?.images, '2GB');
});

test('why Docker is missing is said in words', () => {
  assert.match(dockerError('', true), /isn’t installed/);
  assert.match(dockerError('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?', false), /isn’t running/);
  assert.match(dockerError('permission denied while trying to connect to the Docker daemon socket', false), /permission denied/);
});

test('only the office’s Docker actions are accepted', () => {
  assert.equal(isDockerOp('container.start'), true);
  assert.equal(isDockerOp('system.prune'), true);
  assert.equal(isDockerOp('container.exec'), false);
  assert.equal(isDockerOp('rm -rf'), false);
});

test('a snapshot lists what the fake daemon has, and a bad name never reaches it', async () => {
  const calls: string[][] = [];
  const exec: DockerExec = async (args) => {
    calls.push(args);
    const key = args.join(' ');
    const ok = (stdout: string): DockerRun => ({ code: 0, stdout, stderr: '', missing: false });
    if (key.startsWith('version')) return ok('27.0.0\n');
    if (key.startsWith('ps')) return ok('{"ID":"abc123def456","Names":"web","Image":"nginx","State":"running","Status":"Up","Ports":"","CreatedAt":""}\n');
    if (key.startsWith('images')) return ok('{"ID":"sha256:aa","Repository":"nginx","Tag":"latest","Size":"1MB","CreatedSince":"now"}\n');
    if (key.startsWith('volume')) return ok('{"Name":"data","Driver":"local","Mountpoint":"/v"}\n');
    if (key.startsWith('network')) return ok('{"ID":"n1","Name":"bridge","Driver":"bridge","Scope":"local"}\n');
    if (key === 'compose version') return ok('Docker Compose version v2\n');
    if (key.startsWith('compose ls')) return ok('[{"Name":"office","Status":"running(1)","ConfigFiles":"/p/compose.yml"}]');
    if (key.startsWith('system df')) return ok('[{"Type":"Images","Size":"1MB"}]');
    if (args[0] === 'start') return ok('');
    if (args[0] === 'logs') return ok('hello\n');
    return { code: 1, stdout: '', stderr: 'no', missing: false };
  };
  const docker = new Docker(() => {}, exec);
  const state = await docker.refresh();
  assert.equal(state.ok, true);
  assert.equal(state.version, '27.0.0');
  assert.equal(state.containers[0].name, 'web');
  assert.equal(state.compose, true);
  assert.equal(state.stacks[0].name, 'office');
  assert.equal(await docker.act('container.start', '-rf'), 'That isn’t a container name.');
  assert.ok(!calls.some((c) => c.includes('-rf')));
  assert.equal(await docker.act('container.start', 'web'), undefined);
  assert.ok(calls.some((c) => c[0] === 'start' && c[1] === 'web'));
  const logs = await docker.logs('web');
  assert.equal(logs.text, 'hello\n');
  docker.stop();
});

test('when the daemon is down the snapshot says so and lists nothing', async () => {
  const exec: DockerExec = async () => ({ code: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon', missing: false });
  const docker = new Docker(() => {}, exec);
  const state = await docker.refresh();
  assert.equal(state.ok, false);
  assert.match(state.error ?? '', /isn’t running/);
  assert.deepEqual(state.containers, []);
  docker.stop();
});

test('a container’s status colour follows its state', () => {
  assert.equal(containerTone({ id: '1', name: 'a', image: 'i', state: 'running', status: '', ports: '', created: '' }), 'good');
  assert.equal(containerTone({ id: '1', name: 'a', image: 'i', state: 'paused', status: '', ports: '', created: '' }), 'warn');
  assert.equal(runningCount([{ id: '1', name: 'a', image: 'i', state: 'running', status: '', ports: '', created: '' }, { id: '2', name: 'b', image: 'i', state: 'exited', status: '', ports: '', created: '' }]), 1);
});
