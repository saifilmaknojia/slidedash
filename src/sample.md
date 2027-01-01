# Field notes
A weekend in the high desert

---

## The route

1. Watch **sunrise** at Keys View
2. Hike through *Hidden Valley*
   - Bring water and stay on the trail
3. Catch sunset at Cap Rock

---

<!-- slidedash layout=columns spacing=comfortable -->

## What to pack

The desert cools quickly after sunset.

- Water and snacks
- A paper map
- A GPS with an offline `.gpx` route

---

## Trail log

```javascript
const trails = ["Hidden Valley", "Cap Rock"];

function printRoute(stops) {
  stops.forEach((stop, i) => {
    console.log(i + 1, stop);
  });
}

printRoute(trails);
```

---

# Plan your visit

---

## The itinerary

| Stop | When | Photos |
| :--- | :---: | ---: |
| **Keys View** | Sunrise | 4 |
| *Hidden Valley* | Morning | 8 |
| Cap Rock | Sunset | 6 |

---

## Trip resources

Check the [park website](https://www.nps.gov/jotr/).

Read the [visitor guide][park-guide].

Share plans with [your hiking group](mailto:hello@example.com).

https://www.nps.gov/jotr/planyourvisit/

---

<!-- slidedash layout=image-right spacing=compact -->

## Desert landscape

Give the view its own space beside a short caption.

![Illustrated desert mountains at sunset][desert]

---

## Make it yours

> Leave no trace. Take your memories home.

Meet at the trailhead.\
Bring a camera and a paper map.

***

Try **Theme**, fullscreen **Preview**, and editable PowerPoint **Export**.

---

## Plan the outing

```mermaid
flowchart LR
  accTitle: Plan the outing
  accDescr: Plan a route, then pack supplies, then explore the park.
  Plan[Plan a route] --> Pack[Pack supplies]
  Pack --> Explore[Explore the park]
```

---

## Photos by stop

```mermaid
xychart-beta
  accTitle: Photos by stop
  accDescr: Bar values are 4, 8 and 6 photos at Keys, Valley and Rock; line values are 3, 5 and 4.
  x-axis [Keys, Valley, Rock]
  y-axis "Photos" 0 --> 10
  bar [4, 8, 6]
  line [3, 5, 4]
```

[park-guide]: https://www.nps.gov/jotr/planyourvisit/ "Joshua Tree visitor guide"
[desert]: sample-landscape.png
