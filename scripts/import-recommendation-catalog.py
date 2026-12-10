#!/usr/bin/env python3
"""Convert public-data station and business CSV files to a SPEC-004 catalog."""
import argparse
import codecs
import csv
import json
import math
from pathlib import Path


def read_rows(path):
    with path.open("rb") as source:
        sample = source.read(65536)
    for encoding in ("utf-8-sig", "cp949"):
        try:
            codecs.getincrementaldecoder(encoding)().decode(sample, final=False)
        except UnicodeDecodeError:
            continue
        with path.open(encoding=encoding, newline="") as source:
            yield from csv.DictReader(source)
        return
    raise ValueError(f"Unsupported CSV encoding: {path}")


def text(row, *keys):
    return next((row[key].strip() for key in keys if (row.get(key) or "").strip()), "")


def location(row, lat_keys, lng_keys):
    try:
        lat, lng = float(text(row, *lat_keys)), float(text(row, *lng_keys))
    except ValueError:
        return None
    if math.isfinite(lat) and math.isfinite(lng) and -90 <= lat <= 90 and -180 <= lng <= 180:
        return lat, lng
    return None


def is_seoul(address):
    return address.split(maxsplit=1)[0] in {"서울", "서울시", "서울특별시"} if address else False


def stations_from(path, seoul_only=False):
    stations = {}
    stations_by_name = {}
    for row in read_rows(path):
        name = text(row, "역사명", "역명")
        address = text(row, "역사도로명주소", "역사도로명", "도로명주소", "역사소재지도로명주소", "역사도로명소재지")
        line = text(row, "노선명") or text(row, "노선번호")
        point = location(row, ("역위도", "역사위도", "위도"), ("역경도", "역사경도", "경도"))
        if not name or not address or not point or (seoul_only and not is_seoul(address)):
            continue
        lat, lng = point
        # 좌표 끝자리가 다른 노선별 환승역 행도 약 300m 안이면 합친다.
        normalized = "".join(name.removesuffix("역").split())
        same_name = stations_by_name.setdefault(normalized, [])
        station = next((record for record in same_name
                        if math.hypot((record["latitude"] - lat) * 111,
                                      (record["longitude"] - lng) * 88) <= 0.3), None)
        if station is None:
            identity = f"{normalized}:{lat:.5f}:{lng:.5f}"
            station = {
                "id": f"public-station:{identity}", "name": name, "address": address,
                "category": "지하철역", "latitude": lat, "longitude": lng, "lines": set(),
            }
            stations[identity] = station
            same_name.append(station)
        if line:
            station["lines"].add(line)
    for station in stations.values():
        station["subwayLine"] = ", ".join(sorted(station.pop("lines"))) or None
    return list(stations.values())


def businesses_from(paths, seoul_only=False):
    businesses = {}
    for path in paths:
        for row in read_rows(path):
            identity = text(row, "상가업소번호")
            name = text(row, "상호명")
            address = text(row, "도로명주소", "지번주소")
            category = text(row, "상권업종소분류명", "표준산업분류명", "상권업종중분류명")
            point = location(row, ("위도",), ("경도",))
            if not all((identity, name, address, category, point)) or (seoul_only and not is_seoul(address)):
                continue
            lat, lng = point
            businesses[identity] = {
                "id": f"public-business:{identity}", "name": name, "address": address,
                "category": category, "latitude": lat, "longitude": lng,
            }
    return list(businesses.values())


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8")


def write_catalog_directory(path, stations, businesses):
    # Use a new directory so removed cells from an older snapshot cannot leak into this one.
    path.mkdir()
    cells = {}
    for item in businesses:
        lat_cell = math.floor(item["latitude"] * 20)
        lng_cell = math.floor(item["longitude"] * 20)
        cells.setdefault((lat_cell, lng_cell), []).append(item)
    shops = path / "businesses"
    shops.mkdir()
    for (lat_cell, lng_cell), records in sorted(cells.items()):
        write_json(shops / f"{lat_cell}_{lng_cell}.json", records)
    write_json(path / "stations.json", stations)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stations", required=True, type=Path)
    parser.add_argument("--businesses", required=True, nargs="+", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--sharded", action="store_true",
                        help="Write a new directory split into coordinate cells.")
    parser.add_argument("--seoul-only", action="store_true",
                        help="Keep station and business addresses in Seoul.")
    args = parser.parse_args()
    stations = stations_from(args.stations, args.seoul_only)
    businesses = businesses_from(args.businesses, args.seoul_only)
    if not stations or not businesses:
        parser.error("No usable station or business records. Check CSV columns and coordinates.")
    if args.sharded:
        write_catalog_directory(args.output, stations, businesses)
    else:
        write_json(args.output, {"stations": stations, "businesses": businesses})
    print(f"Stations: {len(stations)}, businesses: {len(businesses)}")


if __name__ == "__main__":
    main()
