# Donut

The spinning terminal donut, computed from the exact equation of a torus: one version in a terminal, one ray tracer on the GPU.

```text
                     ............
               ..:::-----=====-----:::..
           ..::--===++++++****++++++==---:..
         .::--==+++****%%%%%%%%%%%%***+++==-::.
       .:--==++***%%%%%##############%%%**++==-:.
     .::-==++***%%%%#######@@@@@@@@@@####%%**++=-:.
    .:--=++****%%%%#######@@@@@@@@@@@@@@@###%%**+=-:.
   .:-==++****%%%%%%%########@@@@@@@@@@@@@@###%%*++=-:.
  .:-==++*****%%%%%%%%%%%%%%#####@@@@@@@@@@@@###%%*+=-:.
 .:--=+++********************%%%####@@@@@@@@@@@##%%*+=-:.
 .:-==+++*******++++========+++**%%%###@@@@@@@@@##%%*+=-:.
 .:-==++*****++++==---::::::---==+**%%%##@@@@@@@###%%*+=-:.
.:--=+++****+++===-::..      ..::-==+**%%###@@@@@##%%**+=-:.
 :--=+++****+++==--:..           .:-==+**%%#########%%*+=-:.
 .:-=+++******++==--:::...         .:-=++*%%########%%*++=-:
 .:-==++********+++===---::.        .:-=++*%%%#####%%%*++=-:.
 .:-==++***%%%%%*****++++==-::.      .:-=++*%%%%##%%%**++=-:.
  .:-=++**%%%%%%%%%%%%%%***+==-:..   .:-==+**%%%%%%%%**+==-:
   .:-=++*%%%############%%**+=--:...::-==++**%%%%%%**++=-:.
    .:-=+**%%###@@@@@@@@@##%%*++=--::---=+++***%%%***++==-:.
     .:-=+**%%###@@@@@@@@@##%%**++======+++*********++==-:.
      .:-=++*%%###@@@@@@@@@##%%***++++++++*********++==-:.
        .:-=++*%%###@@@@@@@###%%%***************+++==--:.
          .:-=++**%%##########%%%%***********++++===-::.
            .:-==++**%%%%%%%%%%%%%*******++++++==--::.
              .::-==+++**************++++++====--::.
                 ..:---===++++++++++++=====---::..
                     ..:::--------------::::..
                            ............
```

One real frame of the terminal version, in an 80 x 32 terminal.

![The ray tracer: a white donut on black, tilted, with the far side of the tube seen through the hole](docs/ray-tracer.webp)

The ray tracer, in a browser. **[See it turn](https://lucasbk38.github.io/Donut/)** (it needs a browser with WebGPU).

## What is here

- `donut/`: ASCII donut written in Heat. The formulas are derived symbolically by the program itself.
- `ray-tracer/`: the same geometry in a WebGPU fragment shader, one ray per pixel.

Heat is my own programming language: it looks like Swift and compiles to TypeScript. It is not public yet and will be released later.

## Run the ray tracer

You need [Bun](https://bun.sh) and a browser with WebGPU.

```sh
cd ray-tracer
bun install
bun run dev        # then open the address Vite prints
bun check/check.ts # compares the shader's maths with a reference solver, about 3 minutes
```

## Run the terminal donut

It needs the Heat compiler, so you cannot run this part until Heat is released. With it, in `donut/`:

```sh
heat main.ht
```

Before the first frame, it prints its whole derivation as LaTeX.

## How it works

**The torus.** Take a ring of radius R in the xy plane and keep every point at distance r from it:

$$\left(\sqrt{x^2+y^2}-R\right)^2 + z^2 = r^2$$

Squaring once more removes the square root:

$$\left(x^2+y^2+z^2+R^2-r^2\right)^2 = 4R^2\,(x^2+y^2)$$

**Rotation.** The donut turns, its equation does not. A unit quaternion q rotates the torus axis, $n = q\,(0,0,1)\,q^{-1}$, and the ray is rewritten in a frame whose z axis is n. In that frame the equation above still holds.

**The ray.** Each character or pixel sends a ray $p(t) = o + t\,d$ with $|d| = 1$. In the terminal the rays are parallel; in the browser they all leave the eye. Put p(t) in the equation and you get a polynomial of degree 4 in t. With $b = o \cdot d$, $c = |o|^2$ and $K = c - R^2 - r^2$:

$$t^4 + 4b\,t^3 + \left(4b^2 + 2K + 4R^2 d_z^2\right)t^2 + \left(4bK + 8R^2 o_z d_z\right)t + K^2 + 4R^2\left(o_z^2 - r^2\right) = 0$$

No real root: the ray misses. Otherwise the smallest root is the visible point. There can be four, because a ray can cross the tube twice.

**Solving it.** The terminal version solves the quartic in closed form (Ferrari's method, through a cubic). The shader works in 32-bit floats, where that loses too much precision. It does two things instead:

- it first moves the ray origin to the point closest to the donut's centre, which keeps the coefficients small;
- it cuts the line at the roots of the second derivative, then of the first. Between two cuts the function only goes up or down, so bisection finds each root.

**Normal and light.** The nearest point of the ring to the hit point p is $q = R\,(p_x, p_y, 0)/\sqrt{p_x^2+p_y^2}$, and the normal is $n_p = (p - q)/r$. The light comes from the camera, so the brightness is $n_{p,z}^2$. The terminal turns it into one of the ten characters ` .:-=+*%#@`.

## A bug worth telling

My first shader used the wrong equation. It took the ring point under the spot where the ray crosses the donut's plane, and intersected a sphere of radius r there: a quadratic, where the torus needs a quartic. Seen from the front this is almost right. Tilted, two round black holes appeared in the middle. On random rays, this shortcut got 27% to 39% of them wrong. The quartic gets the same number of roots as the reference on 200,000 rays.

## Limits

- A ray that only grazes the tube can be missed by a pixel.
- The numeric check runs the maths in JavaScript with 32-bit rounding, not on a GPU.
- The terminal version reads the terminal size once, at start.

## License

[MIT](LICENSE)
