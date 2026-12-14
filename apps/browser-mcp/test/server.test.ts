// 빈 서버가 메모리 전송으로 이어지는지 본다(BT05).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config';
import { createServer } from '../src/server';

describe('createServer', () => {
  it('이름 needed-browser, 버전 0.1.0', async () => {
    const config = parseConfig(['--headless', '--profile-dir', '/tmp/unused-profile'], {}, 'linux', '/home/tester');
    const server = createServer(config);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    expect(client.getServerVersion()).toMatchObject({ name: 'needed-browser', version: '0.1.0' });
    await client.close();
    await server.close();
  });
});
