# Teren: research i plan budowy

Najpierw wnioski z researchu, potem plan.

**Decyzja (2026-11-29): wariant A, teren to wysokość i materiał kratki.**

---

## 1. Co pokazał research

### Jak robią to gry podobne do naszej

| Gra / narzędzie | Co robi autor mapy | Co robi system |
|---|---|---|
| **Townscaper** (Oskar Stålberg) | Tylko klika: postaw / usuń blok, wybierz kolor. „That's it.” | Patrzy na **narożniki** między blokami i dla każdego układu wstawia **gotowy kawałek modelu**. Duże kształty są przewidywalne, drobne detale się różnią. |
| **Bad North** (ten sam autor) | – | Wyspy z ~300 gotowych kawałków dopasowanych krawędziami. |
| **Factorio** | – | Klify stawiane z gotowych kawałków wzdłuż linii, gdzie teren przekracza próg wysokości. |
| **Yūgen's Terrain Toolkit** (wtyczka Godot dla stylizowanych gier 3D z kamerą z góry) | Pędzle: podnieś / obniż / wyrównaj / wygładź, malowanie tekstur, malowanie trawy. Każda kratka ma **wysokość**. | Z różnic wysokości sam robi ściany i klify (marching squares), miesza tekstury, sieje trawę. Jedno główne ustawienie: jak „kanciasty” albo „zaokrąglony” ma być teren. |
| **Tribes of Midgard**, Valheim, gry na Unreal/Unity | Rzeźbi teren wysokości, maluje warstwy tekstur. | Mieszanie tekstur na granicach (splat + mieszanie po wysokości tekstury), klify to **gotowe moduły skał** (z Twojego pliku: prosty, narożnik zewnętrzny, narożnik wewnętrzny, 2 wysokości, 2 warianty, czapki). |

### Trzy techniki, na których to wszystko stoi

1. **Siatka podwójna / marching squares** (Townscaper, Yūgen, Factorio, autotiling w 2D):
   - Dane trzyma się w kratkach (wysokość, materiał), a model składa się w **narożnikach**, gdzie spotykają się 4 kratki.
   - Każdy narożnik ma jeden z 16 układów (6 unikalnych, reszta to obroty).
   - Dla każdego układu jest gotowy kawałek: płasko, prosta ściana, narożnik zewnętrzny, narożnik wewnętrzny…
   - Krawędzie wychodzą zaokrąglone i naturalne, a nie kanciaste jak bloki.
   - Ta sama metoda obsługuje **wiele materiałów** (piasek, trawa, kamień).
2. **Mieszanie tekstur (splat) z mieszaniem po wysokości:**
   - Każdy punkt terenu ma wagi materiałów.
   - Shader miesza tekstury, a „wyższy” fragment tekstury wygrywa: kamyki wystają spod trawy.
   - Na ścianach tekstura jest rzutowana z trzech stron (triplanar), żeby się nie rozciągała.
3. **Gotowe moduły zamiast generowania kamień po kamieniu:**
   - Wygląd robi zestaw kilkunastu kawałków (kit).
   - System tylko wybiera, który kawałek gdzie postawić.
   - Wygląd zmienia się, podmieniając kit, a nie ruszając suwakami.

### Najważniejszy wniosek

Wszystkie te gry są **prostsze niż to, co zacząłem budować**:
- autor mapy stawia tylko wysokość i materiał;
- system ma **stałe reguły** (narożnik → kawałek, materiały → mieszanie);
- **wygląd siedzi w kawałkach modeli i teksturach**, a nie w dziesiątkach ustawień.

Mój generator „kamień po kamieniu” z kartami i suwakami to zła droga: dużo opcji, a efekt i tak wygląda jak mur, nie jak skała z TOM.

---

## 2. Decyzja, którą musisz podjąć: bloki 3D czy wysokość kratki

| | **A. Wysokość kratki (polecam)** | **B. Pełne bloki 3D (jak dziś)** |
|---|---|---|
| Co stawiasz | Każda kratka mapy: wysokość + materiał. Pędzle: podnieś, obniż, wyrównaj, maluj materiał (już są w edytorze). | Dowolne bloki w 3D, jeden na drugim. |
| Jaskinie, nawisy, mosty z terenu | Nie (mosty i budowle to obiekty) | Tak |
| Złożoność systemu | Mała: to dokładnie Yūgen / TOM / Factorio | Duża: marching cubes 3D, 256 układów zamiast 16 |
| Klify, skarpy, przejścia | Proste i sprawdzone | Dużo trudniejsze |
| Kopanie | Obniżanie wysokości | Pełne |

Z zakresu ustalonego wcześniej (kopanie na razie pomijamy, kamera z góry, styl TOM) wynika **A**.

**Co się stanie z mapami:** nic. Dalej budujesz z bloków, a teren czyta z nich wysokość i materiał. Kształt zostaje.

---

## 3. Plan (wariant A)

Każdy etap to osobny PR, z testami, zrzutami i pomiarem wydajności. Po każdym widzisz efekt w edytorze.

### Etap 1. Odczyt terenu: wysokość i materiał kratki
- Mapa zapisuje się jak dziś, czyli jako bloki: edytor, zapis i Twoje mapy zostają bez zmian. Teren czyta z każdej kolumny bloków:
  - **wysokość** wierzchu (półbloki dają pół, płytki ćwiartkę);
  - **materiał wierzchu**;
  - **materiał na każdym poziomie kolumny**. To z niego klif wie, że pod trawą jest kamień.
- Bloki wiszące w powietrzu (nawisy) teren pomija. Edytor pokazuje ostrzeżenie z liczbą takich kolumn.
- **Gotowe, gdy:** odczyt jest przetestowany na obu mapach i edytor ostrzega o nawisach.

### Etap 2. Powierzchnia: jedna ciągła siatka z mieszaniem materiałów
- Teren rysowany na siatce podwójnej:
  - płaskie miejsca bez kratki;
  - materiał w każdym narożniku.
- Shader miesza materiały: splat i mieszanie po wysokości tekstury, tekstury w przestrzeni świata.
- Na start obecne tekstury. Malowane przyjdą w etapie 5.
- **Gotowe, gdy:** trawa przechodzi w ścieżkę i piasek nieregularną granicą, bez kratki.

### Etap 3. Uskoki: klify z kawałków według układu narożnika
- Gdzie sąsiednie kratki różnią się wysokością, system dla każdego narożnika wybiera kawałek. 6 typów (z obrotami):
  - prosta ściana;
  - narożnik zewnętrzny;
  - narożnik wewnętrzny;
  - koniec;
  - dwa przypadki ukośne.
- Każdy typ jest w 2 wysokościach (1 i 2 bloki) i 2–3 wariantach. Na górnej krawędzi stoją czapki.
- **Materiał klifu bierze się z materiału kratki:**
  - kamień daje skałę;
  - ziemia daje skarpę z korzeniami;
  - piasek daje osypisko.
- **Kit kawałków:**
  - na start generuję go raz w kodzie, jako osobne modele w `assets/`;
  - później można go podmienić na modele zrobione w Blenderze albo kupione, bez zmiany systemu.
- Kawałki rysowane jako instancje: kilka wywołań rysowania na całą mapę.
- **Gotowe, gdy:** uskok z Twojej mapy testowej wygląda jak klif z TOM, łącznie z narożnikami.

### Etap 4. Podgląd na żywo w edytorze
- Po zmianie wysokości albo materiału przebudowuje się tylko otoczenie zmiany, od razu.
- Edytujesz i od razu widzisz klify i przejścia, bez Bake.
- Przełącznik „pokaż kratkę” do precyzyjnej pracy.
- **Gotowe, gdy:** malowanie i podnoszenie terenu pokazuje wynik w mniej niż 100 ms.

### Etap 5. Wygląd: malowane tekstury i kit w stylu TOM
- Malowane tekstury: trawa, ziemia, kamień, piasek, ścieżka.
- Lepszy kit klifów: rzeźbione kawałki, ręcznie albo kupione.

### Etap 6. Dekoracje według reguł
- Kępki trawy na trawie i kamyki wzdłuż granic ścieżek.
- Rozsiewane automatycznie, gęstość zależna od poziomu jakości.

### Czego NIE będzie
- Kart materiałów z suwakami w edytorze. Materiał to: tekstura, kit klifu, dekoracje. Ustawiam je raz w kodzie i plikach, a wygląd zmienia się podmianą kawałków albo tekstur.
- Generowania kamień po kamieniu.

---

## 4. Co z tym, co już zrobione

| Element | Los |
|---|---|
| W1: światło, kolory, mgła | Zostaje |
| Game View | Zostaje |
| Generator „kamienie w warstwach” (PR #31, w `develop`) | Do zastąpienia w etapie 3. Może posłużyć do jednorazowego wygenerowania kitu skał. |
| Karty materiałów (PR #33) | Zamknięte bez merge'a |
| Bloki w edytorze | Zostają jako sposób budowania; teren czyta z nich wysokość i materiał (etap 1) |

---

## 5. Źródła

- [How Townscaper works (Game Developer)](https://www.gamedeveloper.com/game-platforms/how-townscaper-works-a-story-four-games-in-the-making)
- [Townscaper (Wikipedia)](https://en.wikipedia.org/wiki/Townscaper)
- [How does Planet work (Boris the Brave)](https://boristhebrave.com/2022/12/18/how-does-planet-work)
- [Quarter-Tile Autotiling (Boris the Brave)](https://www.boristhebrave.com/2023/05/31/quarter-tile-autotiling/)
- [Classification of Tilesets (Boris the Brave)](https://www.boristhebrave.com/2021/11/14/classification-of-tilesets/)
- [Marching cubes tutorial (Boris the Brave)](https://boristhebrave.com/2018/04/15/marching-cubes-3d-tutorial)
- [Yūgen's Terrain Authoring Toolkit (GitHub)](https://github.com/ToumaKamijou/Yugens-Terrain-Authoring-Toolkit)
- [Autotile 3D for Godot GridMap](https://lanternkit.itch.io/autotile-3d)
- [Dual grid tilemap system (jess::codes port)](https://github.com/jamesplease/dual-grid-tilemap-system-godot-gdscript)
- [Dual Tilemap Autotiling Technique (Excalibur.js)](https://excaliburjs.com/blog/Dual%20Tilemap%20Autotiling%20Technique)
- [Factorio Friday Facts #219: Cliffs](https://factorio.com/blog/post/fff-219)
- [Texture splatting (Wikipedia)](https://en.wikipedia.org/wiki/Texture_splatting)
- [Smooth terrains, Voxel Tools docs](https://voxel-tools.readthedocs.io/en/latest/smooth_terrain/)
- [Tri-planar texture mapping (Tuts+)](https://code.tutsplus.com/use-tri-planar-texture-mapping-for-better-terrain--gamedev-13821a)
- [TerrainHeightBlend shader](https://github.com/unitycoder/TerrainHeightBlend-Shader)
- [Enshrouded building guide (fan wiki)](https://enshroudedviki.com/building-guide)
