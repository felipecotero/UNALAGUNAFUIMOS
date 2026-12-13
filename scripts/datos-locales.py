"""Reconstruye data/local.js con Python 3, sin dependencias.

Ejecutar tras sustituir cualquiera de las dos grillas: python3 scripts/datos-locales.py
"""
import base64
import gzip
import struct
import zlib
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'data'


def height_deltas():
    heights = struct.unpack('<168000h', (DATA / 'sabana_dem.bin').read_bytes())
    if not 0 < min(heights) <= max(heights) < 5000:
        raise ValueError('Cotas fuera del intervalo del altiplano')
    # Diferencia respecto a la fila anterior, signo en el bit bajo (zigzag).
    # Separar ambos bytes deja largas series de ceros para gzip.
    words = [0] * len(heights)
    for i, height in enumerate(heights):
        d = height - (heights[i - 400] if i >= 400 else 0)
        words[i] = (d << 1) ^ (d >> 15)
    return bytes(w & 255 for w in words) + bytes(w >> 8 for w in words)


def paeth(left, up, corner):
    trial = left + up - corner
    return min((left, up, corner), key=lambda h: abs(trial - h))


def urban_codes():
    # Leer solo el formato de wsf_year.png: PNG gris de 8 bits sin entrelazado.
    # Así el respaldo conserva los códigos sin conversión de color en el navegador.
    png = (DATA / 'wsf_year.png').read_bytes()
    width, height = 2000, 2100
    if (png[:8] != b'\x89PNG\r\n\x1a\n' or png[12:16] != b'IHDR' or
            png[16:29] != struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0)):
        raise ValueError('Se esperaba una grilla PNG gris de 2000 × 2100')
    stream = bytearray()
    pos = 8
    while pos < len(png):
        length = struct.unpack_from('>I', png, pos)[0]
        end = pos + 8 + length
        if zlib.crc32(png[pos+4:end]) != struct.unpack_from('>I', png, end)[0]:
            raise ValueError('PNG dañado')
        if png[pos+4:pos+8] == b'IDAT':
            stream.extend(png[pos+8:end])
        pos = end + 4
    pixels = zlib.decompress(stream)
    if len(pixels) != height * (width + 1):
        raise ValueError('PNG incompleto')
    codes = bytearray()
    prior = bytes(width)
    for i in range(0, len(pixels), width + 1):
        kind = pixels[i]
        row = bytearray(pixels[i+1:i+1+width])
        if kind > 4:
            raise ValueError('Filtro de PNG desconocido')
        if kind:
            for x in range(width):
                left, up = row[x-1] if x else 0, prior[x]
                if kind == 1:
                    estimate = left
                elif kind == 2:
                    estimate = up
                elif kind == 3:
                    estimate = (left + up) // 2
                else:
                    estimate = paeth(left, up, prior[x-1] if x else 0)
                row[x] = (row[x] + estimate) & 255
        codes.extend(row)
        prior = row
    if min(codes) != 0 or max(codes) != 31:
        raise ValueError('Códigos WSF fuera del intervalo esperado')
    return codes


def pack(data):
    return base64.b64encode(gzip.compress(data, compresslevel=9, mtime=0)).decode('ascii')


if __name__ == '__main__':
    content = (
        '// Generado con python3 scripts/datos-locales.py\n'
        'const LagunaArchive = {\n'
        f"    deltas: '{pack(height_deltas())}',\n"
        f"    urban: '{pack(urban_codes())}'\n"
        '};\n'
    )
    (DATA / 'local.js').write_text(content, encoding='ascii')
    print('data/local.js', len(content), 'bytes')
