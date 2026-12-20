// Direct transcription of page 2's printed adult one-way cells, including merged
// cells. No zone model, subtraction, interpolation, or reverse-direction inference.
export const GUIDE_TABLES = [
  { file: 'R0070-NorthEastCorridor-Rider%20Guide.pdf', columns: ['NY', 'NP/HB', 'NA'], rows: `
New York Penn Station|-,6.30,17.50
Secaucus|5.05,5.05,17.50
Newark Penn Station|6.30,4.20,12.40
Newark Int'l Airport|17.50,12.40,-
North Elizabeth;Elizabeth|8.75,3.65,12.40
Linden|10.30,5.05,13.80
Rahway|11.20,6.05,14.80
Metropark|13.05,7.85,16.60
Metuchen|14.30,9.10,17.85
Edison|16.10,10.95,19.70
New Brunswick;Jersey Ave|17.00,11.80,20.55
Princeton Junction|19.50,14.30,23.05
Princeton|21.60,16.40,25.15
Hamilton|19.75,14.60,23.35
Trenton|20.35,15.15,23.90` },
  { file: 'R0080-NJCoastLine-Rider%20Guide.pdf', columns: ['NY', 'HB/NP', 'NA'], rows: `
Avenel|11.80,6.60,15.35
Woodbridge|13.05,7.85,16.60
Perth Amboy|14.85,9.70,18.45
South Amboy|16.10,10.95,19.70
Aberdeen-Matawan|17.95,12.75,21.50
Hazlet|18.25,13.05,21.80
Middletown|18.50,13.35,22.10
Red Bank|19.50,14.30,23.05
Little Silver;Monmouth Park|19.50,14.30,23.05
Long Branch;Elberon|19.75,14.60,23.35
Allenhurst;Asbury Park;Bradley Beach|19.75,14.60,23.35
Belmar;Spring Lake|20.35,15.15,23.90
Manasquan;Point Pleasant;Bay Head|20.35,15.15,23.90` },
  { file: 'R0030-MontclairBoonton-Rider%20Guide.pdf', columns: ['NY', 'HB', 'ND'], rows: `
Watsessing;Bloomfield;Glen Ridge|8.15,6.05,2.65
Bay Street;Walnut Street;Watchung Ave;Upper Montclair|8.75,6.60,2.65
Mountain Ave;Montclair Heights;Montclair State Univ|9.40,7.85,3.65
Little Falls|11.20,9.70,5.05
Wayne Rt 23;Mountain View|11.80,10.95,6.05
Lincoln Park|13.05,11.80,6.60
Towaco|14.30,12.75,8.15
Boonton;Mountain Lakes|17.00,13.35,10.95
Denville|18.25,14.30,11.20
Dover|18.50,14.30,11.80
Mount Arlington;Lake Hopatcong;Netcong;Mount Olive;Hackettstown|19.50,14.60,11.80` },
  { file: 'R0040-MorrisEssex-Rider%20Guide.pdf', columns: ['NY', 'HB', 'ND'], rows: `
Newark Broad St|6.30,4.20,-
East Orange;Brick Church;Orange|8.15,6.05,2.65
Highland Avenue;Mountain Station;South Orange|8.75,6.60,2.65
Maplewood|9.40,7.85,3.65
Millburn;Short Hills|10.30,9.10,4.50
Summit|11.80,10.95,6.05
Chatham|13.05,11.80,6.60
Madison|14.30,12.75,8.15
Convent Station|14.85,13.05,9.10
Morristown|17.00,13.35,10.95
Morris Plains;Mount Tabor;Denville|18.25,14.30,11.20
Dover|18.50,14.30,11.80
Mount Arlington;Lake Hopatcong;Netcong;Mount Olive;Hackettstown|19.50,14.60,11.80
New Providence|11.80,10.95,6.05
Murray Hill|13.05,11.80,6.60
Berkeley Heights|14.30,12.75,8.15
Gillette|14.85,13.05,9.10
Stirling;Millington;Lyons|17.00,13.35,10.95
Basking Ridge;Bernardsville|18.25,14.30,11.20
Far Hills|18.50,14.30,11.80
Peapack;Gladstone|19.50,14.60,11.80` },
  { file: 'R0060-Raritan%20Valley-Rider%20Guide.pdf', columns: ['NY', 'NP/HB'], rows: `
Union Station|8.75,3.65
Roselle Park|9.40,4.20
Cranford|10.30,5.05
Garwood;Westfield|11.20,6.05
Fanwood|11.80,6.60
Netherwood|13.05,7.85
Plainfield|14.30,9.10
Dunellen|14.85,9.70
Bound Brook|17.00,11.80
Bridgewater|17.95,12.75
Somerville;Raritan|18.50,13.35
North Branch;White House|19.50,14.30
Lebanon;Annandale;High Bridge|19.75,14.60` },
  { file: 'R0010-Pascack%20Valley-Rider%20Guide.pdf', columns: ['NY', 'HB'], rows: `
Wood-Ridge|6.60,5.05
Teterboro|8.15,6.05
Essex St;Anderson St|8.75,6.60
New Bridge Landing;River Edge|9.40,7.85
Oradell|10.30,9.10
Emerson|11.20,9.70
Westwood;Hillsdale|11.55,9.75
Woodcliff Lake;Park Ridge;Montvale|11.55,9.75
Pearl River;Nanuet;Spring Valley|11.55,9.75` },
  { file: 'R0020-MainBergen-Rider%20Guide.pdf', columns: ['NY', 'HB'], rows: `
Rutherford|6.60,5.05
Wesmont;Garfield|8.15,6.05
Plauderville|8.75,6.60
Broadway;Radburn|9.40,7.85
Glen Rock (Boro Hall)|11.20,9.70
Secaucus|5.05,3.65
Kingsland;Lyndhurst|6.30,4.20
Delawanna|6.60,5.05
Passaic|8.15,6.05
Clifton|8.75,6.60
Paterson|9.40,7.85
Hawthorne|10.30,9.10
Glen Rock (Main Line)|11.20,9.70
Ridgewood|11.80,10.95
Ho-Ho-Kus;Waldwick|13.05,11.00
Allendale|14.30,11.00
Ramsey;Ramsey Route 17|14.80,11.00
Mahwah;Suffern|14.80,11.00
Sloatsburg;Tuxedo|14.80,11.00
Harriman|16.30,12.50
Salisbury Mills|17.80,14.00
Campbell Hall|19.30,15.50
Middletown, NY|20.30,16.50
Otisville|21.80,18.00
Port Jervis|24.05,20.25` },
  { file: 'R0090-Atlantic%20City-Rider%20Guide.pdf', columns: ['AC', 'PH'], rows: `
Atlantic City|-,13.05
Absecon|1.80,12.45
Egg Harbor City|4.20,12.45
Hammonton|6.05,9.70
Atco|6.05,8.45
Lindenwold|6.30,6.30
Cherry Hill;Pennsauken|8.45,5.05
Philadelphia|13.05,-` },
] as const;
