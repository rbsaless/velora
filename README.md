# Velora

Aplicação de notas e organização inspirada no Notion, feita só com HTML,
CSS e JavaScript puro, sem framework e sem etapa de build. As notas ficam
salvas no próprio navegador, com backup opcional em arquivo ou no Google
Drive.

**Usar agora:** https://rbsaless.github.io/velora/

## Recursos

- Páginas e subpáginas em árvore, com busca de notas na barra lateral
- Editor por blocos: digite `/` para inserir blocos (títulos, listas,
  tarefas, citações, código, tabela, colunas, imagem e subpágina)
- Barra de formatação ao selecionar texto (negrito, itálico, cor,
  destaque, link, alinhamento, fonte e tamanho)
- Arrastar blocos para reordenar, favoritos e modo escuro/claro
- Exportar a nota em Markdown (`.md`)
- Salvar e importar tudo em um arquivo `.json`
- Backup e restauração na nuvem pelo Google Drive do próprio usuário
  (pasta escondida do app, só a conta dele consegue ler)
- Indicador de uso do armazenamento local do navegador

## Tecnologias

- HTML, CSS e JavaScript puro (três arquivos: `index.html`, `style.css`,
  `app.js`)
- `localStorage` do navegador para guardar as notas
- Google Drive API (opcional, para o backup na nuvem)
- Publicado com GitHub Pages

## Como rodar localmente

Na pasta do projeto:

```bash
python -m http.server 8000
```

Depois abra http://localhost:8000 no navegador. Abrir o `index.html`
direto pelo arquivo (`file://`) funciona para editar, mas o backup no
Google Drive exige o servidor local ou o endereço publicado.
