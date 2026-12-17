# depdiff

> **¿Qué puede hacer esta versión de tu dependencia que la anterior no podía?**

`depdiff` compara dos versiones de un paquete npm y detecta las **capacidades nuevas** que aparecen entre ellas: llamadas de red a dominios nuevos, lectura de credenciales, ejecución de procesos, `eval`, código ofuscado y scripts de instalación. Después asigna a cada cambio un puntaje de riesgo calibrado con machine learning, con una explicación de por qué lo marcó.

> [!NOTE]
> Proyecto en desarrollo activo.

## Estado

**Listo: fase 1 (CLI)**
- Descarga desde npm con verificación de integridad y caché local. El paquete se lee en memoria y su código nunca se ejecuta ni se escribe en disco.
- Rechaza tarballs con path traversal, enlaces hacia fuera del paquete o tamaños abusivos.
- `depdiff compare` detecta capacidades nuevas de red, archivos sensibles, procesos, variables de entorno, ejecución dinámica, ofuscación, scripts de instalación y binarios.
- Código de salida `1` si aparece algo de riesgo alto, para usarlo en CI.
- El análisis corre en un proceso aparte: un archivo que tumba el parser se marca como riesgo alto y el análisis sigue.

**Siguiente: fase 2 (CI).** `depdiff scan` sobre lockfiles, scoring con reglas, reportes y GitHub Action.

**Después:** dataset y modelo de riesgo.

Para probar lo que hay (Node 22.22.2 o superior):

```bash
pnpm install
pnpm build
node dist/cli/index.js compare axios@1.6.8 axios@1.7.0
```

## El problema

Cuando actualizas una dependencia, confías en que la versión nueva hace lo mismo que la anterior con algunos arreglos. Los ataques a la cadena de suministro de npm se aprovechan justo de esa confianza: un atacante roba las credenciales de un mantenedor y publica una versión de un paquete legítimo y popular que, de repente, **hace algo que nunca había hecho**, como robar tokens, exfiltrar variables de entorno o abrir una puerta trasera.

`npm audit` no lo detecta, porque solo busca vulnerabilidades conocidas (CVEs), y el malware recién publicado no tiene CVE.

## Cómo funciona

```
lockfile antes ─┐
                ├─► paquetes que cambiaron ─► descarga + extracción (sin ejecutar nada)
lockfile después┘                                       │
                                                        ▼
        puntaje + explicación ◄─ diff de capacidades ◄─ análisis del AST
```

1. Compara los lockfiles y encuentra las dependencias que cambiaron o que son nuevas, incluidas las transitivas.
2. Descarga ambas versiones y las analiza de forma estática. **Nunca ejecuta el código.**
3. Recorre el AST y extrae qué puede hacer cada versión.
4. Calcula el **diff de capacidades** y le asigna un puntaje de riesgo.
5. Lo reporta en la terminal, como comentario en el PR, en SARIF o en un reporte HTML.

## En qué se diferencia

| | `npm audit` | Escáneres de paquetes | **depdiff** |
|---|---|---|---|
| Detecta malware sin CVE | ❌ | ✅ | ✅ |
| Pregunta que se hace | ¿Tiene vulnerabilidades conocidas? | ¿Este paquete parece malicioso? | **¿Qué cambió en su comportamiento?** |
| Baseline | — | Reglas genéricas | **El propio paquete** |
| Foco | CVEs | Install scripts + patrones | **Código de runtime** + install scripts |

- **Diff primero.** No juzga el código en abstracto. Que `axios` haga llamadas de red es normal; que una librería de colores empiece a leer `~/.npmrc` y a hacer `fetch` a un dominio nuevo es la señal. Usar a cada paquete como su propio baseline reduce los falsos positivos.
- **Pensado para lo que viene.** npm 12 desactiva por defecto los scripts de instalación, así que lo esperable es que los atacantes muevan el payload al código que se ejecuta al importar. `depdiff` analiza ese código, no solo los `postinstall`.
- **Local y determinista.** Corre en tu máquina o en tu CI, sin mandar tu código a ningún servicio. La misma entrada da siempre el mismo resultado.
- **Medido y explicable.** El modelo está calibrado (un 80% de riesgo significa algo) y cada alerta explica qué capacidades la dispararon. El benchmark contra herramientas open source es reproducible.

## Uso (planeado)

```bash
# Comparar dos versiones de un paquete
depdiff compare paquete@1.2.0 paquete@1.2.1

# Analizar los cambios de dependencias entre dos commits
depdiff scan --base main --head HEAD
```

También estará disponible como **GitHub Action** que comenta en cada PR que modifique un lockfile.

## Stack

TypeScript + Node.js · oxc (parser) · SQLite (caché) · Python + LightGBM / transformers (entrenamiento) · ONNX (inferencia sin Python)

## Licencia

MIT
