// Who is on the other end of a loopback hook request. A hook token can be read from another
// same-user process, so a review verdict is accepted only when that process is the hired reviewer
// or one of its children.
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';

/** The pid whose TCP socket is connected to the hook server from this request, if /proc shows it. */
export function peerPid(remotePort: number | undefined, localPort: number | undefined): number | undefined {
  if (!remotePort || !localPort) return undefined;
  const inode = socketInode(remotePort, localPort);
  if (inode === undefined) return undefined;
  let names: string[];
  try {
    names = readdirSync('/proc');
  } catch {
    return undefined;
  }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let fds: string[];
    try {
      fds = readdirSync(`/proc/${name}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      try {
        if (readlinkSync(`/proc/${name}/fd/${fd}`) === `socket:[${inode}]`) return Number(name);
      } catch {
        // raced with the process exiting
      }
    }
  }
  return undefined;
}

/** True when `pid` is `ancestor` or a descendant of it. */
export function descendedFrom(pid: number, ancestor: number): boolean {
  let current = pid;
  for (let i = 0; i < 32 && current > 1; i++) {
    if (current === ancestor) return true;
    const parent = parentPid(current);
    if (parent === undefined || parent === current) return false;
    current = parent;
  }
  return false;
}

function parentPid(pid: number): number | undefined {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /^PPid:\s+(\d+)/m.exec(status);
    return match ? Number(match[1]) : undefined;
  } catch {
    return undefined;
  }
}

function socketInode(remotePort: number, localPort: number): string | undefined {
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 10) continue;
      const local = portOf(cols[1]);
      const remote = portOf(cols[2]);
      // The client socket: local port is the caller, remote port is the hook server.
      if (local === remotePort && remote === localPort) return cols[9];
    }
  }
  return undefined;
}

function portOf(addr: string | undefined): number | undefined {
  const hex = addr?.split(':')[1];
  if (!hex) return undefined;
  return Number.parseInt(hex, 16);
}
