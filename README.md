<div align="center">

<img src="docs/banner.png" alt="PlanMat — Planejamento de Experimentos (DoE) & Otimização Estatística" width="100%">

[![Versão](docs/badges/badge-versao.svg)](https://github.com/Tech-Thiago/planmat/releases)
[![Status](docs/badges/badge-status.svg)](https://planmat-lab.web.app/)
[![Plataforma](docs/badges/badge-plataforma.svg)](https://planmat-lab.web.app/)
[![Licença](docs/badges/badge-licenca.svg)](#-licença)

</div>

---

## 📖 O que é

O **PlanMat** é uma plataforma web gratuita para **Planejamento de Experimentos (DoE)**, **Metodologia de Superfície de Resposta (RSM)** e **otimização multi-resposta**, pensada para engenharia de materiais, processos químicos e laboratórios de pesquisa. Você cadastra os fatores do seu processo, o PlanMat gera a matriz experimental, e depois de rodar os ensaios você cola os resultados e recebe a análise estatística completa: ANOVA, diagnóstico de resíduos, gráficos prontos para periódico e o ponto ótimo de operação.

> [!TIP]
> Todo o processamento estatístico (NumPy e SciPy) roda **100% localmente no navegador**, via WebAssembly (Pyodide). Os dados experimentais nunca saem da sua máquina.

🔗 **Acesse em [planmat-lab.web.app](https://planmat-lab.web.app/)**

<div align="center">

<br>

<img src="docs/screenshot.png" alt="Tela de cadastro de projeto no PlanMat, com delineamento fatorial completo" width="100%">

</div>

---

## ✨ Recursos principais

| | |
|---|---|
| 🧮 **Delineamentos experimentais** | Fatorial Completo $2^k$ (2 a 4 fatores), Composto Central — **CCD** (rotacionável e centrado nas faces) e **Box-Behnken** (3 e 4 fatores) |
| 📊 **Análise estatística completa** | Regressão OLS, **ANOVA Tipo III** com Erro Puro e Falta de Ajuste, método de **Lenth** para modelos saturados, $R^2$, $R^2_{\text{aj}}$, PRESS e $R^2_{\text{pred}}$ |
| 🧭 **Redução interativa de modelo** | Ajuste de coeficientes direto na tabela, com aviso de hierarquia de termos |
| 📈 **Gráficos "pronto para periódico"** | Pareto, Efeitos Principais, Interações, Resíduos vs. Ajustados, QQ-Plot, Contorno 2D e Superfície 3D, com paletas acessíveis (Okabe-Ito e escala de cinza) |
| 🔍 **Diagnóstico automático** | Normalidade (Shapiro-Wilk) e Falta de Ajuste, com recomendações práticas |
| 🎯 **Otimização** | Resposta única e multi-resposta por **Desejabilidade Composta de Derringer & Suich**, com validação por Intervalo de Predição |
| 💾 **Fluxo completo de laboratório** | Projeto versionado (`.planmat.json`), importação/exportação em Excel e CSV, relatórios em Word, PDF e pacote LaTeX/Overleaf |
| 🌐 **Interface trilíngue** | Português (BR), inglês e espanhol |

---

## 🧪 Validação científica

O motor `planmat_engine` é auditado continuamente pela suíte `pytest` contra casos clássicos de referência de *Design and Analysis of Experiments* (Douglas C. Montgomery):

| Benchmark | Referência | Métricas verificadas | Diferença ($\|\Delta\|$) |
| :--- | :--- | :--- | :---: |
| **Fatorial $2^2$ ($r = 3$)** | Montgomery, Exemplo 6.1 | Efeitos ($A, B, AB$), $F_A = 53{,}1915$, $F_B = 19{,}1489$, $R^2 = 90{,}30\%$, $R^2_{\text{aj}} = 86{,}66\%$ | $< 10^{-12}$ |
| **CCD Rotacionável ($k = 2$, $n_c = 5$)** | Montgomery, Tabela 11.6 | Coeficientes, Falta de Ajuste ($F = 1{,}7817$, $p = 0{,}2897$), $R^2 = 98{,}28\%$, ótimo $(86{,}95\text{ min};\; 176{,}53\text{ °C})$ | $< 10^{-6}$ |

Os dois exemplos podem ser carregados e reproduzidos ao vivo na própria interface, pelo modal **Validação & Métodos**.

---

## 🚀 Como rodar localmente

**Pré-requisitos:** Python 3.10+ (com `numpy`, `scipy` e `pytest`) e Node.js 20+ com `npm`.

**Motor estatístico e testes:**
```bash
# Na raiz do repositório
pip install numpy scipy pytest
pytest
```

**Aplicação web:**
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

## 📚 Como citar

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

---

## 🤝 Contribuindo

Sugestões, relatos de bugs e pull requests são bem-vindos! Abra uma [issue](https://github.com/Tech-Thiago/planmat/issues) contando o que encontrou ou o que gostaria de ver.

## 📄 Licença

Este projeto está sob uma licença de uso pessoal. Veja o arquivo [LICENSE.md](LICENSE.md) para os termos completos.

---

<div align="center">

<br>

<img src="docs/icone.png" width="26" align="absmiddle" alt="ícone PlanMat"> **Feito por [Tech-Thiago](https://github.com/Tech-Thiago)**

Se este projeto te ajudou, deixe uma ⭐

</div>
