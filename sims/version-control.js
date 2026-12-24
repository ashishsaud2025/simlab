const { edit, stage, commit, branch, switchTo, merge, resolve } = GitStory;

Engine.register(GitStory({
  name: 'Version control: branches, conflicts and fast-forward',
  files: ['README.md', 'app.js'],
  story: [
    edit('app.js', 'add the signup form'),
    stage('app.js'),
    commit('Add signup form'),

    branch('feature/validation'),
    edit('app.js', 'validate the email field'),
    stage('app.js'),
    commit('Validate email'),
    edit('app.js', 'require 8-character passwords'),
    stage('app.js'),
    commit('Require 8-char passwords'),

    switchTo('main'),
    edit('app.js', 'fix the signup heading typo'),
    stage('app.js'),
    commit('Fix signup heading typo'),

    switchTo('feature/validation'),
    merge('main'),
    resolve('app.js'),
    commit("Merge branch 'main' into feature/validation"),

    switchTo('main'),
    merge('feature/validation')
  ]
}));
