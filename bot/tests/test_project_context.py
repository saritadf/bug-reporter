import pytest

from fixer_bot.project_context import ProjectContext, is_writable, project_scope, repo_path

BASE = {"id": "lista-de-casa", "name": "Lista de casa", "githubRepo": "saritadf/lista-de-casa"}


def test_defaults_and_checkout_location():
    project = ProjectContext.from_service(BASE)
    assert project.base_branch == "main"
    assert project.writable_paths == ("src/", "data/")
    with project_scope(project):
        assert repo_path().endswith("saritadf__lista-de-casa")


@pytest.mark.parametrize("repo", ["", "no-slash", "a/b/c", "../evil/x", "owner/repo name"])
def test_rejects_malformed_repos(repo):
    with pytest.raises(ValueError):
        ProjectContext.from_service({**BASE, "githubRepo": repo})


@pytest.mark.parametrize(
    "paths,path,allowed",
    [
        (["src/"], "src/app.ts", True),
        (["src/"], "srcx/app.ts", False),
        (["src/"], "README.md", False),
        ([""], "index.html", True),
        ([""], ".git/config", False),
        ([""], "node_modules/x/index.js", False),
        (["src/"], "src/../README.md", False),
    ],
)
def test_writable_paths(paths, path, allowed):
    with project_scope(ProjectContext.from_service({**BASE, "writablePaths": paths})):
        assert is_writable(path) is allowed


@pytest.mark.parametrize("path", ["../outside.txt", "..", ".", ".git", "src/../../x"])
def test_never_writable_even_for_whole_repo_projects(path):
    with project_scope(ProjectContext.from_service({**BASE, "writablePaths": [""]})):
        assert is_writable(path) is False
