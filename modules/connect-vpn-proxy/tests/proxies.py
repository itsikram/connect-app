#!/usr/bin/env python3
"""Stand-in public proxies for the VPN Browser check (run.sh).

Each one listens on 127.0.0.1 and behaves like a kind of server found on the
free lists:

  18081  good HTTP proxy (CONNECT)
  18082  good SOCKS5 proxy
  18083  dead: takes the connection and closes it
  18084  liar: says "connected", then answers with its own web page
  18085  refuser: answers CONNECT with 403
  18086  silent: takes the connection and never answers

Every tunnel a good proxy opens is written to the log file (first argument),
which is how the check knows that a page really went through a proxy. While
the flag file (second argument) exists, the good proxies behave as dead ones.
"""
import asyncio
import os
import sys

LOG = sys.argv[1]
DOWN_FLAG = sys.argv[2]


def note(line):
    with open(LOG, "a", encoding="utf-8") as log:
        log.write(line + "\n")


def down():
    return os.path.exists(DOWN_FLAG)


async def pipe(reader, writer):
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except Exception:
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def relay(reader, writer, host, port):
    try:
        up_reader, up_writer = await asyncio.wait_for(asyncio.open_connection(host, port), 15)
    except Exception:
        return False
    return up_reader, up_writer


async def read_head(reader):
    head = b""
    while b"\r\n\r\n" not in head:
        chunk = await reader.read(4096)
        if not chunk:
            return None
        head += chunk
        if len(head) > 16384:
            return None
    return head


async def good_http(reader, writer):
    try:
        if down():
            return
        head = await read_head(reader)
        if not head:
            return
        line = head.split(b"\r\n", 1)[0].decode("latin-1")
        parts = line.split(" ")
        if len(parts) != 3 or parts[0] != "CONNECT":
            note("http OTHER " + line)
            writer.write(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            return
        host, _, port = parts[1].rpartition(":")
        note("http CONNECT %s:%s" % (host, port))
        link = await relay(reader, writer, host.strip("[]"), int(port))
        if not link:
            writer.write(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            return
        up_reader, up_writer = link
        writer.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
        await writer.drain()
        await asyncio.gather(pipe(reader, up_writer), pipe(up_reader, writer))
    except Exception:
        pass
    finally:
        writer.close()


async def good_socks(reader, writer):
    try:
        if down():
            return
        greeting = await reader.readexactly(2)
        await reader.readexactly(greeting[1])
        writer.write(b"\x05\x00")
        await writer.drain()
        request = await reader.readexactly(4)
        kind = request[3]
        if kind == 1:
            host = ".".join(str(b) for b in await reader.readexactly(4))
            how = "address"
        elif kind == 3:
            length = (await reader.readexactly(1))[0]
            host = (await reader.readexactly(length)).decode("latin-1")
            how = "name"
        elif kind == 4:
            raw = await reader.readexactly(16)
            host = ":".join("%x" % int.from_bytes(raw[i:i + 2], "big") for i in range(0, 16, 2))
            how = "address"
        else:
            return
        port = int.from_bytes(await reader.readexactly(2), "big")
        note("socks5 CONNECT %s:%s by-%s" % (host, port, how))
        link = await relay(reader, writer, host, port)
        if not link:
            writer.write(b"\x05\x05\x00\x01" + bytes(6))
            await writer.drain()
            return
        up_reader, up_writer = link
        writer.write(b"\x05\x00\x00\x01" + bytes(6))
        await writer.drain()
        await asyncio.gather(pipe(reader, up_writer), pipe(up_reader, writer))
    except Exception:
        pass
    finally:
        writer.close()


async def dead(reader, writer):
    writer.close()


async def liar(reader, writer):
    try:
        if not await read_head(reader):
            return
        writer.write(b"HTTP/1.1 200 OK\r\n\r\n")
        await writer.drain()
        await reader.read(4096)
        body = b"<html><body>Buy our proxy plan</body></html>"
        writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n%s" % (len(body), body))
        await writer.drain()
    except Exception:
        pass
    finally:
        writer.close()


async def refuser(reader, writer):
    try:
        await read_head(reader)
        writer.write(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
        await writer.drain()
    except Exception:
        pass
    finally:
        writer.close()


async def silent(reader, writer):
    try:
        await asyncio.sleep(60)
    finally:
        writer.close()


async def main():
    servers = [
        (good_http, 18081), (good_socks, 18082), (dead, 18083),
        (liar, 18084), (refuser, 18085), (silent, 18086),
    ]
    for handler, port in servers:
        await asyncio.start_server(handler, "127.0.0.1", port)
    note("ready")
    await asyncio.Event().wait()


asyncio.run(main())
