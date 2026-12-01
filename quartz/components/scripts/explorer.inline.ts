import { FileTrieNode } from "../../util/fileTrie"
import { FullSlug, resolveRelative, simplifySlug } from "../../util/path"
import { ContentDetails } from "../../plugins/emitters/contentIndex"
import type { PublicNavigationNode } from "../../util/publicContent"

type MaybeHTMLElement = HTMLElement | undefined

interface ParsedOptions {
  folderClickBehavior: "collapse" | "link"
  folderDefaultState: "collapsed" | "open"
  useSavedState: boolean
  sortFn: (a: FileTrieNode, b: FileTrieNode) => number
  filterFn: (node: FileTrieNode) => boolean
  mapFn: (node: FileTrieNode) => void
  order: "sort" | "filter" | "map"[]
}

type FolderState = {
  path: string
  collapsed: boolean
}

let currentExplorerState: Array<FolderState>
let nextFolderChildrenId = 0

function directChildWithClass(parent: HTMLElement, className: string): HTMLElement | undefined {
  return Array.from(parent.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains(className),
  )
}

function directChildTag(parent: HTMLElement, tagName: string): HTMLElement | undefined {
  return Array.from(parent.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.tagName.toLowerCase() === tagName,
  )
}

function folderContainsSlug(folderPath: string | undefined, slug: FullSlug): boolean {
  if (!folderPath) return false

  const folderSlug = simplifySlug(folderPath as FullSlug).replace(/\/$/, "")
  const currentSlug = simplifySlug(slug).replace(/\/$/, "")
  return (
    folderSlug !== "/" && (currentSlug === folderSlug || currentSlug.startsWith(`${folderSlug}/`))
  )
}

function isHomeSlug(slug: FullSlug): boolean {
  return simplifySlug(slug) === "/"
}

function updateExplorerState(folderPath: string | undefined, collapsed: boolean) {
  if (!folderPath) return

  const currentFolderState = currentExplorerState.find((item) => item.path === folderPath)
  if (currentFolderState) {
    currentFolderState.collapsed = collapsed
  } else {
    currentExplorerState.push({
      path: folderPath,
      collapsed,
    })
  }
}

function persistExplorerState() {
  localStorage.setItem("fileTree", JSON.stringify(currentExplorerState))
}

type DirectFolderItem = {
  folderContainer: HTMLElement
  folderOuter: HTMLElement
}

function directFolderItems(parentList: Element): DirectFolderItem[] {
  return Array.from(parentList.children)
    .filter((child): child is HTMLElement => child instanceof HTMLElement)
    .map((child) => ({
      folderContainer: directChildWithClass(child, "folder-container"),
      folderOuter: directChildWithClass(child, "folder-outer"),
    }))
    .filter((item): item is DirectFolderItem => Boolean(item.folderContainer && item.folderOuter))
}

function closeFolderTree(folderContainer: HTMLElement, folderOuter: HTMLElement) {
  setFolderState(folderOuter, true)
  updateExplorerState(folderContainer.dataset.folderpath, true)

  const childList = directChildTag(folderOuter, "ul")
  if (!childList) return

  for (const child of directFolderItems(childList)) {
    closeFolderTree(child.folderContainer, child.folderOuter)
  }
}

function closeSiblingFolders(folderContainer: HTMLElement) {
  const parentList = folderContainer.parentElement?.parentElement
  if (!parentList) return

  for (const sibling of directFolderItems(parentList)) {
    if (sibling.folderContainer === folderContainer) continue

    closeFolderTree(sibling.folderContainer, sibling.folderOuter)
  }
}

function enforceCurrentFolderPath(parentList: Element, currentSlug: FullSlug) {
  const folderItems = directFolderItems(parentList)
  const currentFolder =
    folderItems.find(
      ({ folderContainer, folderOuter }) =>
        folderContainer.dataset.folderpath === currentSlug || folderOuter.querySelector(".active"),
    ) ??
    folderItems.find(({ folderContainer }) =>
      folderContainsSlug(folderContainer.dataset.folderpath, currentSlug),
    )

  if (!currentFolder) return

  for (const item of folderItems) {
    const shouldCollapse = item !== currentFolder
    if (shouldCollapse) {
      closeFolderTree(item.folderContainer, item.folderOuter)
    } else {
      setFolderState(item.folderOuter, false)
      updateExplorerState(item.folderContainer.dataset.folderpath, false)
    }
  }

  const childList = directChildTag(currentFolder.folderOuter, "ul")
  if (childList) {
    enforceCurrentFolderPath(childList, currentSlug)
  }
}

function openFolderOnly(this: HTMLElement) {
  const folderContainer = this.closest(".folder-container") as MaybeHTMLElement
  if (!folderContainer) return

  const childFolderContainer = folderContainer.nextElementSibling as MaybeHTMLElement
  if (!childFolderContainer) return

  setFolderState(childFolderContainer, false)
  updateExplorerState(folderContainer.dataset.folderpath, false)
  closeSiblingFolders(folderContainer)
  persistExplorerState()
}

function setExplorerState(explorer: HTMLElement, open: boolean, mobile: boolean) {
  explorer.classList.toggle("collapsed", !open)
  explorer.querySelector(".mobile-explorer")?.setAttribute("aria-expanded", String(open))
  const content = explorer.querySelector<HTMLElement>(".explorer-content")
  if (content) content.inert = mobile && !open
  document.documentElement.classList.toggle("mobile-no-scroll", mobile && open)
}

function toggleExplorer(this: HTMLElement) {
  const explorer = this.closest<HTMLElement>(".explorer")
  if (!explorer) return
  setExplorerState(explorer, explorer.classList.contains("collapsed"), true)
}

function toggleFolder(evt: MouseEvent) {
  evt.stopPropagation()
  const folderContainer = (evt.currentTarget as HTMLElement).closest(
    ".folder-container",
  ) as MaybeHTMLElement
  if (!folderContainer) return
  const childFolderContainer = folderContainer.nextElementSibling as MaybeHTMLElement
  if (!childFolderContainer) return

  const shouldCollapse = childFolderContainer.classList.contains("open")
  if (shouldCollapse) {
    closeFolderTree(folderContainer, childFolderContainer)
  } else {
    setFolderState(childFolderContainer, false)
    updateExplorerState(folderContainer.dataset.folderpath, false)
    closeSiblingFolders(folderContainer)
  }

  persistExplorerState()
}

function createFileNode(currentSlug: FullSlug, node: FileTrieNode): HTMLLIElement {
  const template = document.getElementById("template-file") as HTMLTemplateElement
  const clone = template.content.cloneNode(true) as DocumentFragment
  const li = clone.querySelector("li") as HTMLLIElement
  const a = li.querySelector("a") as HTMLAnchorElement
  a.href = resolveRelative(currentSlug, node.slug)
  a.dataset.for = node.slug
  a.textContent = node.displayName

  if (currentSlug === node.slug) {
    a.classList.add("active")
  }

  return li
}

function createFolderNode(
  currentSlug: FullSlug,
  node: FileTrieNode,
  opts: ParsedOptions,
): HTMLLIElement {
  const template = document.getElementById("template-folder") as HTMLTemplateElement
  const clone = template.content.cloneNode(true) as DocumentFragment
  const li = clone.querySelector("li") as HTMLLIElement
  const folderContainer = li.querySelector(".folder-container") as HTMLElement
  const titleContainer = folderContainer.querySelector("div") as HTMLElement
  const folderOuter = li.querySelector(".folder-outer") as HTMLElement
  const folderToggle = li.querySelector(".folder-toggle") as HTMLButtonElement
  const ul = folderOuter.querySelector("ul") as HTMLUListElement

  const folderPath = node.slug
  folderContainer.dataset.folderpath = folderPath

  if (currentSlug === folderPath) {
    folderContainer.classList.add("active")
  }

  if (opts.folderClickBehavior === "link") {
    // Replace button with link for link behavior
    const button = titleContainer.querySelector(".folder-button") as HTMLElement
    const a = document.createElement("a")
    a.href = resolveRelative(currentSlug, folderPath)
    a.dataset.for = folderPath
    a.className = "folder-title"
    a.textContent = node.displayName
    button.replaceWith(a)
  } else {
    const span = titleContainer.querySelector(".folder-title") as HTMLElement
    span.textContent = node.displayName
  }

  // if the saved state is collapsed or the default state is collapsed
  const isCollapsed =
    currentExplorerState.find((item) => item.path === folderPath)?.collapsed ??
    opts.folderDefaultState === "collapsed"

  // if this folder is a prefix of the current path we
  // want to open it anyways
  const folderIsPrefixOfCurrentSlug =
    folderContainsSlug(folderPath, currentSlug) ||
    node.entries().some(([slug]) => slug === currentSlug)
  const shouldOpen = folderIsPrefixOfCurrentSlug || (isHomeSlug(currentSlug) && !isCollapsed)

  folderOuter.id = `folder-children-${nextFolderChildrenId++}`
  folderToggle.setAttribute("aria-controls", folderOuter.id)
  setFolderState(folderOuter, !shouldOpen)

  for (const child of node.children) {
    const childNode = child.isFolder
      ? createFolderNode(currentSlug, child, opts)
      : createFileNode(currentSlug, child)
    ul.appendChild(childNode)
  }

  return li
}

function applyNavigation(trie: FileTrieNode, navigation: PublicNavigationNode[]) {
  const rules = new Map(navigation.map((category) => [category.slug, category]))
  const entries = new Map(trie.entries())
  const parents = new Map<FileTrieNode, FileTrieNode>()
  for (const folder of entries.values()) {
    for (const child of folder.children) parents.set(child, folder)
  }

  function move(node: FileTrieNode, destination: FileTrieNode) {
    const parent = parents.get(node)
    if (!parent || parent === destination) return
    for (
      let ancestor: FileTrieNode | undefined = destination;
      ancestor;
      ancestor = parents.get(ancestor)
    ) {
      if (ancestor === node) return
    }
    parent.children = parent.children.filter((child) => child !== node)
    destination.children.push(node)
    parents.set(node, destination)
  }

  for (const [slug, node] of entries) {
    const rule = rules.get(slug)
    if (rule) {
      node.displayName = rule.title
      const parent = rule.parentSlug ? entries.get(rule.parentSlug) : trie
      if (parent) move(node, parent)
      continue
    }
    const category = node.data?.categoryPath
    if (category && !folderContainsSlug(category, slug)) {
      const destination = entries.get(category)
      if (destination) move(node, destination)
    }
  }

  return (a: FileTrieNode, b: FileTrieNode) =>
    (rules.get(a.slug)?.order ?? Number.MAX_SAFE_INTEGER) -
    (rules.get(b.slug)?.order ?? Number.MAX_SAFE_INTEGER)
}

async function setupExplorer(currentSlug: FullSlug) {
  const allExplorers = document.querySelectorAll("div.explorer") as NodeListOf<HTMLElement>

  for (const explorer of allExplorers) {
    const dataFns = JSON.parse(explorer.dataset.dataFns || "{}")
    const opts: ParsedOptions = {
      folderClickBehavior: (explorer.dataset.behavior || "collapse") as "collapse" | "link",
      folderDefaultState: (explorer.dataset.collapsed || "collapsed") as "collapsed" | "open",
      useSavedState: explorer.dataset.savestate === "true",
      order: dataFns.order || ["filter", "map", "sort"],
      sortFn: new Function("return " + (dataFns.sortFn || "undefined"))(),
      filterFn: new Function("return " + (dataFns.filterFn || "undefined"))(),
      mapFn: new Function("return " + (dataFns.mapFn || "undefined"))(),
    }

    // Get folder state from local storage
    const storageTree = localStorage.getItem("fileTree")
    const serializedExplorerState = storageTree && opts.useSavedState ? JSON.parse(storageTree) : []
    const oldIndex = new Map<string, boolean>(
      serializedExplorerState.map((entry: FolderState) => [entry.path, entry.collapsed]),
    )

    const data = await fetchData
    const entries = [...Object.entries(data)] as [FullSlug, ContentDetails][]
    const trie = FileTrieNode.fromEntries(entries)
    const navigation: PublicNavigationNode[] = JSON.parse(explorer.dataset.navigation || "[]")
    const orderNavigation = applyNavigation(trie, navigation)
    const hidden: Set<FullSlug> = new Set(JSON.parse(explorer.dataset.hiddenNavigation || "[]"))
    if (hidden.size) trie.filter((node) => !hidden.has(node.slug))

    // Apply functions in order
    for (const fn of opts.order) {
      switch (fn) {
        case "filter":
          if (opts.filterFn) trie.filter(opts.filterFn)
          break
        case "map":
          if (opts.mapFn) trie.map(opts.mapFn)
          break
        case "sort":
          if (opts.sortFn) trie.sort((a, b) => orderNavigation(a, b) || opts.sortFn(a, b))
          break
      }
    }

    // Get folder paths for state management
    const folderPaths = trie.getFolderPaths()
    currentExplorerState = folderPaths.map((path) => {
      const previousState = oldIndex.get(path)
      return {
        path,
        collapsed:
          previousState === undefined ? opts.folderDefaultState === "collapsed" : previousState,
      }
    })

    const explorerUl = explorer.querySelector(".explorer-ul")
    if (!explorerUl) continue

    // Create and insert new content
    const fragment = document.createDocumentFragment()
    for (const child of trie.children) {
      const node = child.isFolder
        ? createFolderNode(currentSlug, child, opts)
        : createFileNode(currentSlug, child)

      fragment.appendChild(node)
    }
    explorerUl.insertBefore(fragment, explorerUl.firstChild)

    if (!isHomeSlug(currentSlug)) {
      enforceCurrentFolderPath(explorerUl, currentSlug)
    }
    persistExplorerState()

    // restore explorer scrollTop position if it exists
    const scrollTop = sessionStorage.getItem("explorerScrollTop")
    if (scrollTop) {
      explorerUl.scrollTop = parseInt(scrollTop)
    } else {
      // try to scroll to the active element if it exists
      const activeElement = explorerUl.querySelector(".active")
      if (activeElement) {
        activeElement.scrollIntoView({ behavior: "smooth" })
      }
    }

    // Set up event handlers
    const explorerButtons = explorer.getElementsByClassName(
      "explorer-toggle",
    ) as HTMLCollectionOf<HTMLElement>
    for (const button of explorerButtons) {
      button.addEventListener("click", toggleExplorer)
      window.addCleanup(() => button.removeEventListener("click", toggleExplorer))
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      const button = explorer.querySelector<HTMLButtonElement>(".mobile-explorer")
      if (
        event.key !== "Escape" ||
        !button?.checkVisibility() ||
        explorer.classList.contains("collapsed")
      )
        return
      event.preventDefault()
      event.stopPropagation()
      setExplorerState(explorer, false, true)
      button.focus()
    }
    explorer.addEventListener("keydown", closeOnEscape)
    window.addCleanup(() => explorer.removeEventListener("keydown", closeOnEscape))

    // Set up folder click handlers
    if (opts.folderClickBehavior === "collapse") {
      const folderButtons = explorer.getElementsByClassName(
        "folder-button",
      ) as HTMLCollectionOf<HTMLElement>
      for (const button of folderButtons) {
        button.addEventListener("click", toggleFolder)
        window.addCleanup(() => button.removeEventListener("click", toggleFolder))
      }
    } else {
      const folderLinks = explorer.querySelectorAll(
        ".folder-container > div > a.folder-title",
      ) as NodeListOf<HTMLElement>
      for (const link of folderLinks) {
        link.addEventListener("click", openFolderOnly)
        window.addCleanup(() => link.removeEventListener("click", openFolderOnly))
      }
    }

    const folderToggles = explorer.getElementsByClassName(
      "folder-toggle",
    ) as HTMLCollectionOf<HTMLElement>
    for (const toggle of folderToggles) {
      toggle.addEventListener("click", toggleFolder)
      window.addCleanup(() => toggle.removeEventListener("click", toggleFolder))
    }
  }
}

document.addEventListener("prenav", async () => {
  // save explorer scrollTop position
  const explorer = document.querySelector(".explorer-ul")
  if (!explorer) return
  sessionStorage.setItem("explorerScrollTop", explorer.scrollTop.toString())
})

document.addEventListener("nav", async (e: CustomEventMap["nav"]) => {
  const currentSlug = e.detail.url
  await setupExplorer(currentSlug)

  for (const explorer of document.getElementsByClassName("explorer")) {
    const explorerElement = explorer as HTMLElement
    const mobileExplorer = explorerElement.querySelector(".mobile-explorer")
    if (!mobileExplorer) continue

    const mobile = mobileExplorer.checkVisibility()
    setExplorerState(explorerElement, !mobile, mobile)

    mobileExplorer.classList.remove("hide-until-loaded")
  }
})

window.addEventListener("resize", function () {
  // Desktop explorer opens by default, and it stays open when the window is resized
  // to mobile screen size. Applies `no-scroll` to <html> in this edge case.
  for (const explorer of document.getElementsByClassName("explorer")) {
    const explorerElement = explorer as HTMLElement
    const mobileExplorer = explorerElement.querySelector(".mobile-explorer")
    if (!mobileExplorer) continue

    const mobile = mobileExplorer.checkVisibility()
    setExplorerState(
      explorerElement,
      !mobile || !explorerElement.classList.contains("collapsed"),
      mobile,
    )
  }
})

function setFolderState(folderElement: HTMLElement, collapsed: boolean) {
  const result = collapsed
    ? folderElement.classList.remove("open")
    : folderElement.classList.add("open")
  const folderContainer = folderElement.previousElementSibling as HTMLElement | null
  const toggle = folderContainer?.querySelector<HTMLButtonElement>(".folder-toggle")
  const title = folderContainer?.querySelector<HTMLElement>(".folder-title")?.textContent?.trim()
  if (toggle) {
    toggle.setAttribute("aria-expanded", String(!collapsed))
    toggle.setAttribute(
      "aria-label",
      `${title ?? "폴더"} 하위 문서 ${collapsed ? "펼치기" : "접기"}`,
    )
  }
  return result
}
