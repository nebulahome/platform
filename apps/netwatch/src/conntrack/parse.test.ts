import { describe, expect, it } from 'vitest';

import { parseFlowLine } from './parse.js';

describe('parseFlowLine', () => {
  it('reads an event line recorded on a 6.6 kernel', () => {
    const line =
      '[1795998424.602659]\t    [NEW] ipv4     2 tcp      6 120 SYN_SENT src=192.168.50.10 dst=192.168.50.1 sport=47896 dport=8443 [UNREPLIED] src=192.168.50.1 dst=192.168.50.10 sport=8443 dport=47896 id=2699367456';
    expect(parseFlowLine(line)).toEqual({
      event: 'new',
      family: 4,
      protocol: 'tcp',
      orig: { src: '192.168.50.10', dst: '192.168.50.1', sport: 47896, dport: 8443, bytes: null },
      reply: { src: '192.168.50.1', dst: '192.168.50.10', sport: 8443, dport: 47896, bytes: null },
      id: 2_699_367_456,
    });
  });

  it('reads a listing line with its bytes', () => {
    const line =
      'ipv6     10 tcp      6 431999 ESTABLISHED src=2001:DB8::5 dst=2001:db8::1 sport=50000 dport=443 packets=10 bytes=1234 src=2001:db8::1 dst=2001:db8::5 sport=443 dport=50000 packets=8 bytes=999 [ASSURED] mark=0 use=1 id=77';
    const flow = parseFlowLine(line);
    expect(flow).toMatchObject({ event: null, family: 6, id: 77 });
    expect(flow?.orig).toEqual({
      src: '2001:db8::5',
      dst: '2001:db8::1',
      sport: 50000,
      dport: 443,
      bytes: 1234,
    });
    expect(flow?.reply?.bytes).toBe(999);
  });

  it('takes the last id of an ICMP line, not the tuple’s', () => {
    const line =
      '[DESTROY] ipv4 2 icmp 1 src=192.168.1.5 dst=1.1.1.1 type=8 code=0 id=4 packets=1 bytes=84 src=1.1.1.1 dst=192.168.1.5 type=0 code=0 id=4 packets=1 bytes=84 id=901';
    expect(parseFlowLine(line)).toMatchObject({ event: 'destroy', protocol: 'other', id: 901 });
  });

  it.each([
    '',
    'conntrack v1.4.8 (conntrack-tools): 12 flow entries have been shown.',
    'WARNING: We have hit ENOBUFS! We are losing events.',
    'ipv4 2 tcp 6 120 SYN_SENT src=999.1.1.1 dst=1.1.1.1 sport=1 dport=2 id=3',
    'ipv4 2 tcp 6 120 SYN_SENT dst=1.1.1.1 sport=1 dport=2 id=3',
  ])('refuses %j', (line) => {
    expect(parseFlowLine(line)).toBeNull();
  });
});
