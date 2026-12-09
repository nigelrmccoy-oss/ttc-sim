# Sources

Every value in the sim is either taken from a source below or marked `ESTIMATE` in the code
and in the data files (`public/data/line1_profile.json` → `structure.*.basis`). Fetched 2026-11-21.

## Data used directly

| What | Source | Licence | Where it is used |
|---|---|---|---|
| Line 1 alignment, stop positions, platform polygons | OpenStreetMap relation [102388](https://www.openstreetmap.org/relation/102388) via Overpass API | ODbL 1.0 | `public/data/line1.json` |
| Tunnel / bridge / layer tags per track way | OpenStreetMap (same relation, way tags) | ODbL 1.0 | `scripts/raw/line1-ways-tags.json` → profile classes |
| Buildings, trees, roads within ~220 m of the line | OpenStreetMap via Overpass | ODbL 1.0 | `public/data/corridor.json` |
| Bare-earth elevation (1 m lidar DTM) | NRCan HRDEM mosaic 1 m, `https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/8_2-mosaic-1m-dtm.tif` (STAC: datacube.services.geo.ca, collection `hrdem-mosaic-1m`) | Open Government Licence – Canada | track profile + terrain tiles (all 7,745 track samples and all 120 terrain tiles came from HRDEM; the AWS Terrarium fallback was not needed) |
| Fallback elevation | AWS Terrain Tiles (Terrarium), `s3.amazonaws.com/elevation-tiles-prod` | see Mapzen/AWS terrain tiles attribution | only where HRDEM is nodata (none on this line) |
| Orthoimagery | [Ontario Imagery Web Map Service](https://ws.lioservices.lrc.gov.on.ca/arcgis2/rest/services/LIO_Imagery/Ontario_Imagery_Web_Map_Service/MapServer) (Toronto: South Central Ontario Orthophotography Project 2023) | Open Government Licence – Ontario ([catalogue](https://data.ontario.ca/dataset/open-ontario-imagery)) | `public/imagery/` (baked locally, **not committed**; run `npm run bake:imagery`) |
| Station facts (coordinates, opening date, platform type, structure, levels, neighbourhood) | English Wikipedia, offline zim `wikipedia_en_all_maxi_2026-08` served by kiwix-serve; per-station article titles in `public/data/line1_stations.json` | CC BY-SA 4.0 (short facts only) | `public/data/line1_stations.json`, HUD station panel, platform side |
| Tunnel structure depths and box dimensions | Derived from HRDEM elevation data and TTC construction reports; smoothed and estimated where no public figure exists | Open Government Licence – Canada (HRDEM), various TTC reports | `public/data/structure_depths.json` |

## Construction / tunnel facts

| Fact | Value | Source |
|---|---|---|
| Steepest Line 1 grade | 4% (north of Summerhill, climbing the Lake Iroquois shoreline) | nycsubway.org, [TTC Yonge-University-Spadina Subway](https://nycsubway.org/wiki/TTC_Yonge-University-Spadina_Subway) |
| 1954 Yonge subway method | cut-and-cover reinforced-concrete "box"; excavated to final grade ~30–40 ft (9.1–12.2 m) below the street | "Strain measurements on the temporary road deck for the Toronto Subway", Proc. ICE 1954 ([doi:10.1680/iicep.1954.11237](https://doi.org/10.1680/iicep.1954.11237)); NRC report ([doi:10.4224/20386636](https://doi.org/10.4224/20386636)) |
| Yonge line north of Bloor | built mostly in open cut; St. Clair–Summerhill section later covered over | Wikipedia, "Line 1 Yonge–University" (Design section) |
| Ellis Portal | the line leaves the tunnel north of Church St / Davenport Rd; the only TTC portal with a name sign | Transit Toronto, [A History of the Original Yonge Subway](https://www.transit-toronto.ca/subway/5102.shtml) |
| Short mined section under the CP tracks near Summerhill | "without the telltale round bore" | Transit Toronto (same page) |
| Cut-and-cover practice (1951) | soldier piles, timber deck, trusses at stations | Transit Toronto, [How Cut and Cover Worked in 1951](https://www.transittoronto.ca/subway/5116.shtml) |
| University line bored sections | Queen's Park and St. Patrick stations are in bored tunnels (circular / semi-circular sections) | Wikipedia, "Line 1 Yonge–University" (Stations section) |
| Spadina line (1978) | from St. George along Spadina Rd, Nordheimer & Cedarvale ravines, surfaces at Eglinton/Allen, ~6 km in the Allen Road median past Wilson | Wikipedia, "Line 1 Yonge–University" |
| TYSSE twin bores | 5.4 m internal diameter, 6.1 m bore; invert 20–30 m below surface (southern tunnels) | Tunnel Business Magazine, [TYSSE – Southern Tunnels](https://tunnelingonline.com/toronto-york-spadina-subway-extension-southern-tunnels/) (Dec 2013); Bidhendi, Amm & Staples, [TAC 2012 paper](https://www.tunnelcanada.ca/document-load.php?dir=2012&file=tac2012Paper103.pdf) |
| TYSSE tunnelling extent | 6.4 km of twin tunnels (8,493 six-segment rings); remaining 2.2 km stations/cut-and-cover; TBMs launched at Downsview Park and Highway 407, extracted at VMC | TTC Project News, [December 2013](https://web.archive.org/web/20140222052920/www.ttc.ca/Spadina/Project_News/Newsletters/News_by_Date/2013/December/Project_News_December_2013.jsp); TAC 2012 paper |
| TYSSE station rail depth | 20 m below street level | blogTO, [New TTC station will claim record for the deepest on the network](https://www.blogto.com/city/2025/03/what-is-deepest-ttc-station/) (31 Mar 2025); RCCAO, [Station to Station](https://rccao.com/research/files/RCCAO-STATION-TO-STATION-REPORT-APRIL2020.pdf) (Apr 2020), §6.0 |
| TYSSE internal tunnel diameter | 5.4 m | TTC/YRRTC, [Yonge Subway Extension Conceptual Design Report, FINAL, March 2012](https://www.yrrtc.ca/PDFs/YSE/2012_ReportConceptualDesign.pdf) (McCormick Rankin–Hatch Mott MacDonald JV), §3.3.1 p. 5 |
| TYSSE environmental assessment | cover 1.5–2 tunnel diameters (9–12 m) | TYSSE EA 2005, [Appendix P Construction Methods Report](https://www.yrrtc.ca/PDFs/EA/SpadinaSubway/2005_AppP_ConstructionMethodsReport_TYSSE.pdf), §3.2, p. 3-3/3-4 |
| TYSSE design criteria | top of tunnel to grade 1.5–2 tunnel dia. ~ 8 m | VNSL Response to Conditions of Approval 2007, [design-criteria table](https://www.yrrtc.ca/PDFs/EA/SpadinaSubway/2007_ResponseConditionsApproval_Hwy7andVaughanNSlink_TYSSE.pdf) |
| Spadina line construction | cut-and-cover through the Forest Hill and Cedarvale Ravines; north under Everden Road to Eglinton Avenue | TTC The Coupler, [45 years ago in 1978](https://coupler.ttc.ca/news/back-track/back-track/45-years-ago-in-1978) |
| North Yonge subway extension | twin tunnels driven with manual shields Eglinton–Lawrence; Lawrence station and scissors crossover cut-and-cover | Transit Toronto, [North Yonge Subway Extension](https://www.transit-toronto.ca/subway/5105.shtml) |
| Spadina line portals | at grade in the Allen Road median; Eglinton West station half underground, half above ground | Transit Toronto, [The Spadina Subway](https://www.transit-toronto.ca/subway/5106.shtml) |

## Estimates (no public figure found yet)

Tunnel rail depths other than the documented ranges, box dimensions, island/side platform widths,
track spacing, portal cover, Rosedale cut depth, vertical-curve radius, tunnel-depth smoothing,
short-tunnel ("covered way") threshold, building heights without OSM tags, tree sizes, road widths.
Each one is labelled `ESTIMATE` where it is defined.

## Toronto Rocket (TR) vehicle parameters

| Parameter | Value | Source |
|---|---|---|
| Line speed | 80 km/h | TTC, [Line 1 Capacity Assessment Report](https://www.ttc.ca/About_the_TTC/Reports_and_Publications/Line_1_Capacity_Assessment_Report) (2020), §3.2 |
| Maximum speed | 88 km/h | TTC, [Line 1 Capacity Assessment Report](https://www.ttc.ca/About_the_TTC/Reports_and_Publications/Line_1_Capacity_Assessment_Report) (2020), §3.2 |

## Found, not yet used (next round)

- TTC board / staff reports on ttc.ca (e.g. Line 1 capacity and ATC reports) – not yet searched for profile drawings.
- City of Toronto Archives: Yonge subway construction photos and plans (1949–54), Spadina line (1978) – plans may give box dimensions and depths; licences vary per item, link only.
- Yonge North Subway Extension (Metrolinx) reports – Finch station tail tracks and the extension profile.
