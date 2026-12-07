# PlanMat — Planejamento de Experimentos (DoE) & Otimização Estatística

[![Firebase Hosting](https://img.shields.io/badge/App_Online-planmat--lab.web.app-blue?logo=firebase)](https://planmat-lab.web.app)
[![Python + Pyodide](https://img.shields.io/badge/Motor-Python_3.10_%7C_Pyodide_WASM-3776AB?logo=python&logoColor=white)](https://pyodide.org/)
[![React + TypeScript](https://img.shields.io/badge/Frontend-React_19_%7C_TypeScript-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Tests](https://img.shields.io/badge/pytest-23_passed-2ea44f)](./tests)

Plataforma web gratuita para **Planejamento de Experimentos (DoE)**, **Metodologia de Superfície de Resposta (RSM)** e **otimização multi-resposta**, projetada para engenharia de materiais, processos químicos e laboratórios de pesquisa. Todo o processamento estatístico (NumPy e SciPy) executa **100% localmente no navegador** via WebAssembly (Pyodide), garantindo privacidade total dos dados experimentais.

**Acesso direto:** **[https://planmat-lab.web.app](https://planmat-lab.web.app)**

---

## Recursos principais

- **Delineamentos experimentais:**
  - Fatorial Completo $2^k$ (2 a 4 fatores, réplicas e pontos centrais)
  - Delineamento Composto Central — **CCD** (Rotacionável e Centrado nas Faces)
  - Delineamento **Box-Behnken** (3 e 4 fatores)
- **Análise estatística completa (`planmat_engine`):**
  - Regressão OLS em variáveis codificadas e conversão exata para unidades reais
  - Tabela **ANOVA Tipo III** com partição em **Erro Puro** e **Falta de Ajuste (*Lack of Fit*)**
  - Método de **Lenth** (PSE, ME e SME) automático para modelos saturados
  - Métricas de qualidade e predição: $R^2$, $R^2_{\text{aj}}$, desvio padrão residual ($s$), estatística **PRESS** (via diagonal da matriz chapéu $h_{ii}$) e **$R^2_{\text{pred}}$**
  - **Redução interativa de modelo** diretamente na tabela de coeficientes, com aviso não bloqueante de hierarquia de termos
- **Diagnóstico inteligente & Gráficos "Pronto para Periódico":**
  - Gráficos interativos Plotly: Pareto, Efeitos Principais, Interações 2 a 2, Resíduos vs. Ajustados, QQ-Plot / Histograma, Contorno 2D e Superfície 3D
  - Diagnóstico automático de normalidade (Shapiro-Wilk) e Falta de Ajuste com recomendações práticas
  - **Modo Periódico** com paletas acessíveis (**Okabe-Ito** para daltônicos e **Escala de cinza P&B**), fonte ampliada para artigos e exportação em **PNG** e **SVG** com fundo branco
- **Otimização e validação na bancada:**
  - Otimização de resposta única e **multi-resposta por Desejabilidade Composta de Derringer & Suich (1980)**
  - Validação experimental por **Intervalo de Predição** para ensaios de confirmação
- **Fluxo completo de laboratório e publicação:**
  - Salvar e abrir projeto completo versionado (`.planmat.json`)
  - Exportação e importação da matriz em **Excel (`.xlsx`)** e **CSV** (suportando `,` e `.` decimal)
  - Exportação de relatórios completos em **Word (`.docx`)**, **PDF** e pacote **LaTeX / Overleaf (`.zip`)**
  - Interface trilíngue (**PT-BR | EN | ES**)

---

## Validação científica

O motor `planmat_engine` é auditado continuamente pela suíte `pytest` contra casos clássicos de referência analítica de *Design and Analysis of Experiments* (Douglas C. Montgomery):

| Benchmark | Referência | Métricas verificadas | Diferença ($\|\Delta\|$) |
| :--- | :--- | :--- | :---: |
| **Fatorial $2^2$ ($r = 3$)** | Montgomery, Exemplo 6.1 | Efeitos ($A, B, AB$), $F_A = 53{,}1915$, $F_B = 19{,}1489$, $R^2 = 90{,}30\%$, $R^2_{\text{aj}} = 86{,}66\%$, $\text{PRESS} = 70{,}5000$, $R^2_{\text{pred}} = 78{,}17\%$ | $< 10^{-12}$ |
| **CCD Rotacionável ($k = 2$, $n_c = 5$)** | Montgomery, Tabela 11.6 | Coeficientes lineares/quadráticos, Falta de Ajuste ($F = 1{,}7817$, $p = 0{,}2897$), $R^2 = 98{,}28\%$, $R^2_{\text{pred}} = 91{,}84\%$, ótimo $(86{,}95\text{ min};\; 176{,}53\text{ °C})$ | $< 10^{-6}$ |

Os dois exemplos podem ser carregados e reproduzidos ao vivo na própria interface pelo modal **Validação & Métodos**.

---

## Como rodar localmente

### Pré-requisitos
- **Python 3.10+** (com `numpy`, `scipy` e `pytest`)
- **Node.js 20+** e `npm`

### 1. Motor estatístico e testes (`pytest`)
```bash
# Na raiz do repositório
pip install numpy scipy pytest
pytest
```

### 2. Aplicação web (`web/`)
```bash
cd web
npm install
npm run dev
```

Para gerar o bundle de produção e verificar tipagem/lint:
```bash
cd web
npx tsc --noEmit
npm run lint
npm run build
```

---

## Como citar

**ABNT:**
> SOUZA, Thiago Silva de. **PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística**. Versão 1.0. Aparecida de Goiânia: Universidade Federal de Goiás (UFG), 2026. Disponível em: https://planmat-lab.web.app.

**APA (7ª ed.):**
> Souza, T. S. de. (2026). *PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística* (Versão 1.0) [Software]. Universidade Federal de Goiás (UFG). https://planmat-lab.web.app

**BibTeX:**
```bibtex
@software{souza2026planmat,
  author       = {Souza, Thiago Silva de},
  title        = {PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística},
  year         = {2026},
  version      = {1.0},
  institution  = {Universidade Federal de Goiás (UFG)},
  url          = {https://planmat-lab.web.app}
}
```
