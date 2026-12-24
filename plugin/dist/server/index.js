import{createRequire}from'module';const require=createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/graceful-fs/polyfills.js
var require_polyfills = __commonJS({
  "node_modules/graceful-fs/polyfills.js"(exports, module) {
    var constants = __require("constants");
    var origCwd = process.cwd;
    var cwd = null;
    var platform = process.env.GRACEFUL_FS_PLATFORM || process.platform;
    process.cwd = function() {
      if (!cwd)
        cwd = origCwd.call(process);
      return cwd;
    };
    try {
      process.cwd();
    } catch (er) {
    }
    if (typeof process.chdir === "function") {
      chdir = process.chdir;
      process.chdir = function(d) {
        cwd = null;
        chdir.call(process, d);
      };
      if (Object.setPrototypeOf) Object.setPrototypeOf(process.chdir, chdir);
    }
    var chdir;
    module.exports = patch;
    function patch(fs18) {
      if (constants.hasOwnProperty("O_SYMLINK") && process.version.match(/^v0\.6\.[0-2]|^v0\.5\./)) {
        patchLchmod(fs18);
      }
      if (!fs18.lutimes) {
        patchLutimes(fs18);
      }
      fs18.chown = chownFix(fs18.chown);
      fs18.fchown = chownFix(fs18.fchown);
      fs18.lchown = chownFix(fs18.lchown);
      fs18.chmod = chmodFix(fs18.chmod);
      fs18.fchmod = chmodFix(fs18.fchmod);
      fs18.lchmod = chmodFix(fs18.lchmod);
      fs18.chownSync = chownFixSync(fs18.chownSync);
      fs18.fchownSync = chownFixSync(fs18.fchownSync);
      fs18.lchownSync = chownFixSync(fs18.lchownSync);
      fs18.chmodSync = chmodFixSync(fs18.chmodSync);
      fs18.fchmodSync = chmodFixSync(fs18.fchmodSync);
      fs18.lchmodSync = chmodFixSync(fs18.lchmodSync);
      fs18.stat = statFix(fs18.stat);
      fs18.fstat = statFix(fs18.fstat);
      fs18.lstat = statFix(fs18.lstat);
      fs18.statSync = statFixSync(fs18.statSync);
      fs18.fstatSync = statFixSync(fs18.fstatSync);
      fs18.lstatSync = statFixSync(fs18.lstatSync);
      if (fs18.chmod && !fs18.lchmod) {
        fs18.lchmod = function(path25, mode, cb) {
          if (cb) process.nextTick(cb);
        };
        fs18.lchmodSync = function() {
        };
      }
      if (fs18.chown && !fs18.lchown) {
        fs18.lchown = function(path25, uid, gid, cb) {
          if (cb) process.nextTick(cb);
        };
        fs18.lchownSync = function() {
        };
      }
      if (platform === "win32") {
        fs18.rename = typeof fs18.rename !== "function" ? fs18.rename : (function(fs$rename) {
          function rename(from, to, cb) {
            var start = Date.now();
            var backoff = 0;
            fs$rename(from, to, function CB(er) {
              if (er && (er.code === "EACCES" || er.code === "EPERM" || er.code === "EBUSY") && Date.now() - start < 6e4) {
                setTimeout(function() {
                  fs18.stat(to, function(stater, st) {
                    if (stater && stater.code === "ENOENT")
                      fs$rename(from, to, CB);
                    else
                      cb(er);
                  });
                }, backoff);
                if (backoff < 100)
                  backoff += 10;
                return;
              }
              if (cb) cb(er);
            });
          }
          if (Object.setPrototypeOf) Object.setPrototypeOf(rename, fs$rename);
          return rename;
        })(fs18.rename);
      }
      fs18.read = typeof fs18.read !== "function" ? fs18.read : (function(fs$read) {
        function read2(fd, buffer, offset, length, position, callback_) {
          var callback;
          if (callback_ && typeof callback_ === "function") {
            var eagCounter = 0;
            callback = function(er, _, __) {
              if (er && er.code === "EAGAIN" && eagCounter < 10) {
                eagCounter++;
                return fs$read.call(fs18, fd, buffer, offset, length, position, callback);
              }
              callback_.apply(this, arguments);
            };
          }
          return fs$read.call(fs18, fd, buffer, offset, length, position, callback);
        }
        if (Object.setPrototypeOf) Object.setPrototypeOf(read2, fs$read);
        return read2;
      })(fs18.read);
      fs18.readSync = typeof fs18.readSync !== "function" ? fs18.readSync : /* @__PURE__ */ (function(fs$readSync) {
        return function(fd, buffer, offset, length, position) {
          var eagCounter = 0;
          while (true) {
            try {
              return fs$readSync.call(fs18, fd, buffer, offset, length, position);
            } catch (er) {
              if (er.code === "EAGAIN" && eagCounter < 10) {
                eagCounter++;
                continue;
              }
              throw er;
            }
          }
        };
      })(fs18.readSync);
      function patchLchmod(fs19) {
        fs19.lchmod = function(path25, mode, callback) {
          fs19.open(
            path25,
            constants.O_WRONLY | constants.O_SYMLINK,
            mode,
            function(err, fd) {
              if (err) {
                if (callback) callback(err);
                return;
              }
              fs19.fchmod(fd, mode, function(err2) {
                fs19.close(fd, function(err22) {
                  if (callback) callback(err2 || err22);
                });
              });
            }
          );
        };
        fs19.lchmodSync = function(path25, mode) {
          var fd = fs19.openSync(path25, constants.O_WRONLY | constants.O_SYMLINK, mode);
          var threw = true;
          var ret;
          try {
            ret = fs19.fchmodSync(fd, mode);
            threw = false;
          } finally {
            if (threw) {
              try {
                fs19.closeSync(fd);
              } catch (er) {
              }
            } else {
              fs19.closeSync(fd);
            }
          }
          return ret;
        };
      }
      function patchLutimes(fs19) {
        if (constants.hasOwnProperty("O_SYMLINK") && fs19.futimes) {
          fs19.lutimes = function(path25, at, mt, cb) {
            fs19.open(path25, constants.O_SYMLINK, function(er, fd) {
              if (er) {
                if (cb) cb(er);
                return;
              }
              fs19.futimes(fd, at, mt, function(er2) {
                fs19.close(fd, function(er22) {
                  if (cb) cb(er2 || er22);
                });
              });
            });
          };
          fs19.lutimesSync = function(path25, at, mt) {
            var fd = fs19.openSync(path25, constants.O_SYMLINK);
            var ret;
            var threw = true;
            try {
              ret = fs19.futimesSync(fd, at, mt);
              threw = false;
            } finally {
              if (threw) {
                try {
                  fs19.closeSync(fd);
                } catch (er) {
                }
              } else {
                fs19.closeSync(fd);
              }
            }
            return ret;
          };
        } else if (fs19.futimes) {
          fs19.lutimes = function(_a, _b, _c, cb) {
            if (cb) process.nextTick(cb);
          };
          fs19.lutimesSync = function() {
          };
        }
      }
      function chmodFix(orig) {
        if (!orig) return orig;
        return function(target, mode, cb) {
          return orig.call(fs18, target, mode, function(er) {
            if (chownErOk(er)) er = null;
            if (cb) cb.apply(this, arguments);
          });
        };
      }
      function chmodFixSync(orig) {
        if (!orig) return orig;
        return function(target, mode) {
          try {
            return orig.call(fs18, target, mode);
          } catch (er) {
            if (!chownErOk(er)) throw er;
          }
        };
      }
      function chownFix(orig) {
        if (!orig) return orig;
        return function(target, uid, gid, cb) {
          return orig.call(fs18, target, uid, gid, function(er) {
            if (chownErOk(er)) er = null;
            if (cb) cb.apply(this, arguments);
          });
        };
      }
      function chownFixSync(orig) {
        if (!orig) return orig;
        return function(target, uid, gid) {
          try {
            return orig.call(fs18, target, uid, gid);
          } catch (er) {
            if (!chownErOk(er)) throw er;
          }
        };
      }
      function statFix(orig) {
        if (!orig) return orig;
        return function(target, options, cb) {
          if (typeof options === "function") {
            cb = options;
            options = null;
          }
          function callback(er, stats) {
            if (stats) {
              if (stats.uid < 0) stats.uid += 4294967296;
              if (stats.gid < 0) stats.gid += 4294967296;
            }
            if (cb) cb.apply(this, arguments);
          }
          return options ? orig.call(fs18, target, options, callback) : orig.call(fs18, target, callback);
        };
      }
      function statFixSync(orig) {
        if (!orig) return orig;
        return function(target, options) {
          var stats = options ? orig.call(fs18, target, options) : orig.call(fs18, target);
          if (stats) {
            if (stats.uid < 0) stats.uid += 4294967296;
            if (stats.gid < 0) stats.gid += 4294967296;
          }
          return stats;
        };
      }
      function chownErOk(er) {
        if (!er)
          return true;
        if (er.code === "ENOSYS")
          return true;
        var nonroot = !process.getuid || process.getuid() !== 0;
        if (nonroot) {
          if (er.code === "EINVAL" || er.code === "EPERM")
            return true;
        }
        return false;
      }
    }
  }
});

// node_modules/graceful-fs/legacy-streams.js
var require_legacy_streams = __commonJS({
  "node_modules/graceful-fs/legacy-streams.js"(exports, module) {
    var Stream = __require("stream").Stream;
    module.exports = legacy;
    function legacy(fs18) {
      return {
        ReadStream,
        WriteStream
      };
      function ReadStream(path25, options) {
        if (!(this instanceof ReadStream)) return new ReadStream(path25, options);
        Stream.call(this);
        var self = this;
        this.path = path25;
        this.fd = null;
        this.readable = true;
        this.paused = false;
        this.flags = "r";
        this.mode = 438;
        this.bufferSize = 64 * 1024;
        options = options || {};
        var keys = Object.keys(options);
        for (var index = 0, length = keys.length; index < length; index++) {
          var key2 = keys[index];
          this[key2] = options[key2];
        }
        if (this.encoding) this.setEncoding(this.encoding);
        if (this.start !== void 0) {
          if ("number" !== typeof this.start) {
            throw TypeError("start must be a Number");
          }
          if (this.end === void 0) {
            this.end = Infinity;
          } else if ("number" !== typeof this.end) {
            throw TypeError("end must be a Number");
          }
          if (this.start > this.end) {
            throw new Error("start must be <= end");
          }
          this.pos = this.start;
        }
        if (this.fd !== null) {
          process.nextTick(function() {
            self._read();
          });
          return;
        }
        fs18.open(this.path, this.flags, this.mode, function(err, fd) {
          if (err) {
            self.emit("error", err);
            self.readable = false;
            return;
          }
          self.fd = fd;
          self.emit("open", fd);
          self._read();
        });
      }
      function WriteStream(path25, options) {
        if (!(this instanceof WriteStream)) return new WriteStream(path25, options);
        Stream.call(this);
        this.path = path25;
        this.fd = null;
        this.writable = true;
        this.flags = "w";
        this.encoding = "binary";
        this.mode = 438;
        this.bytesWritten = 0;
        options = options || {};
        var keys = Object.keys(options);
        for (var index = 0, length = keys.length; index < length; index++) {
          var key2 = keys[index];
          this[key2] = options[key2];
        }
        if (this.start !== void 0) {
          if ("number" !== typeof this.start) {
            throw TypeError("start must be a Number");
          }
          if (this.start < 0) {
            throw new Error("start must be >= zero");
          }
          this.pos = this.start;
        }
        this.busy = false;
        this._queue = [];
        if (this.fd === null) {
          this._open = fs18.open;
          this._queue.push([this._open, this.path, this.flags, this.mode, void 0]);
          this.flush();
        }
      }
    }
  }
});

// node_modules/graceful-fs/clone.js
var require_clone = __commonJS({
  "node_modules/graceful-fs/clone.js"(exports, module) {
    "use strict";
    module.exports = clone;
    var getPrototypeOf = Object.getPrototypeOf || function(obj) {
      return obj.__proto__;
    };
    function clone(obj) {
      if (obj === null || typeof obj !== "object")
        return obj;
      if (obj instanceof Object)
        var copy = { __proto__: getPrototypeOf(obj) };
      else
        var copy = /* @__PURE__ */ Object.create(null);
      Object.getOwnPropertyNames(obj).forEach(function(key2) {
        Object.defineProperty(copy, key2, Object.getOwnPropertyDescriptor(obj, key2));
      });
      return copy;
    }
  }
});

// node_modules/graceful-fs/graceful-fs.js
var require_graceful_fs = __commonJS({
  "node_modules/graceful-fs/graceful-fs.js"(exports, module) {
    var fs18 = __require("fs");
    var polyfills = require_polyfills();
    var legacy = require_legacy_streams();
    var clone = require_clone();
    var util = __require("util");
    var gracefulQueue;
    var previousSymbol;
    if (typeof Symbol === "function" && typeof Symbol.for === "function") {
      gracefulQueue = /* @__PURE__ */ Symbol.for("graceful-fs.queue");
      previousSymbol = /* @__PURE__ */ Symbol.for("graceful-fs.previous");
    } else {
      gracefulQueue = "___graceful-fs.queue";
      previousSymbol = "___graceful-fs.previous";
    }
    function noop() {
    }
    function publishQueue(context, queue2) {
      Object.defineProperty(context, gracefulQueue, {
        get: function() {
          return queue2;
        }
      });
    }
    var debug2 = noop;
    if (util.debuglog)
      debug2 = util.debuglog("gfs4");
    else if (/\bgfs4\b/i.test(process.env.NODE_DEBUG || ""))
      debug2 = function() {
        var m = util.format.apply(util, arguments);
        m = "GFS4: " + m.split(/\n/).join("\nGFS4: ");
        console.error(m);
      };
    if (!fs18[gracefulQueue]) {
      queue = global[gracefulQueue] || [];
      publishQueue(fs18, queue);
      fs18.close = (function(fs$close) {
        function close(fd, cb) {
          return fs$close.call(fs18, fd, function(err) {
            if (!err) {
              resetQueue();
            }
            if (typeof cb === "function")
              cb.apply(this, arguments);
          });
        }
        Object.defineProperty(close, previousSymbol, {
          value: fs$close
        });
        return close;
      })(fs18.close);
      fs18.closeSync = (function(fs$closeSync) {
        function closeSync(fd) {
          fs$closeSync.apply(fs18, arguments);
          resetQueue();
        }
        Object.defineProperty(closeSync, previousSymbol, {
          value: fs$closeSync
        });
        return closeSync;
      })(fs18.closeSync);
      if (/\bgfs4\b/i.test(process.env.NODE_DEBUG || "")) {
        process.on("exit", function() {
          debug2(fs18[gracefulQueue]);
          __require("assert").equal(fs18[gracefulQueue].length, 0);
        });
      }
    }
    var queue;
    if (!global[gracefulQueue]) {
      publishQueue(global, fs18[gracefulQueue]);
    }
    module.exports = patch(clone(fs18));
    if (process.env.TEST_GRACEFUL_FS_GLOBAL_PATCH && !fs18.__patched) {
      module.exports = patch(fs18);
      fs18.__patched = true;
    }
    function patch(fs19) {
      polyfills(fs19);
      fs19.gracefulify = patch;
      fs19.createReadStream = createReadStream;
      fs19.createWriteStream = createWriteStream;
      var fs$readFile = fs19.readFile;
      fs19.readFile = readFile3;
      function readFile3(path25, options, cb) {
        if (typeof options === "function")
          cb = options, options = null;
        return go$readFile(path25, options, cb);
        function go$readFile(path26, options2, cb2, startTime) {
          return fs$readFile(path26, options2, function(err) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([go$readFile, [path26, options2, cb2], err, startTime || Date.now(), Date.now()]);
            else {
              if (typeof cb2 === "function")
                cb2.apply(this, arguments);
            }
          });
        }
      }
      var fs$writeFile = fs19.writeFile;
      fs19.writeFile = writeFile;
      function writeFile(path25, data, options, cb) {
        if (typeof options === "function")
          cb = options, options = null;
        return go$writeFile(path25, data, options, cb);
        function go$writeFile(path26, data2, options2, cb2, startTime) {
          return fs$writeFile(path26, data2, options2, function(err) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([go$writeFile, [path26, data2, options2, cb2], err, startTime || Date.now(), Date.now()]);
            else {
              if (typeof cb2 === "function")
                cb2.apply(this, arguments);
            }
          });
        }
      }
      var fs$appendFile = fs19.appendFile;
      if (fs$appendFile)
        fs19.appendFile = appendFile;
      function appendFile(path25, data, options, cb) {
        if (typeof options === "function")
          cb = options, options = null;
        return go$appendFile(path25, data, options, cb);
        function go$appendFile(path26, data2, options2, cb2, startTime) {
          return fs$appendFile(path26, data2, options2, function(err) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([go$appendFile, [path26, data2, options2, cb2], err, startTime || Date.now(), Date.now()]);
            else {
              if (typeof cb2 === "function")
                cb2.apply(this, arguments);
            }
          });
        }
      }
      var fs$copyFile = fs19.copyFile;
      if (fs$copyFile)
        fs19.copyFile = copyFile;
      function copyFile(src, dest, flags, cb) {
        if (typeof flags === "function") {
          cb = flags;
          flags = 0;
        }
        return go$copyFile(src, dest, flags, cb);
        function go$copyFile(src2, dest2, flags2, cb2, startTime) {
          return fs$copyFile(src2, dest2, flags2, function(err) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([go$copyFile, [src2, dest2, flags2, cb2], err, startTime || Date.now(), Date.now()]);
            else {
              if (typeof cb2 === "function")
                cb2.apply(this, arguments);
            }
          });
        }
      }
      var fs$readdir = fs19.readdir;
      fs19.readdir = readdir3;
      var noReaddirOptionVersions = /^v[0-5]\./;
      function readdir3(path25, options, cb) {
        if (typeof options === "function")
          cb = options, options = null;
        var go$readdir = noReaddirOptionVersions.test(process.version) ? function go$readdir2(path26, options2, cb2, startTime) {
          return fs$readdir(path26, fs$readdirCallback(
            path26,
            options2,
            cb2,
            startTime
          ));
        } : function go$readdir2(path26, options2, cb2, startTime) {
          return fs$readdir(path26, options2, fs$readdirCallback(
            path26,
            options2,
            cb2,
            startTime
          ));
        };
        return go$readdir(path25, options, cb);
        function fs$readdirCallback(path26, options2, cb2, startTime) {
          return function(err, files) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([
                go$readdir,
                [path26, options2, cb2],
                err,
                startTime || Date.now(),
                Date.now()
              ]);
            else {
              if (files && files.sort)
                files.sort();
              if (typeof cb2 === "function")
                cb2.call(this, err, files);
            }
          };
        }
      }
      if (process.version.substr(0, 4) === "v0.8") {
        var legStreams = legacy(fs19);
        ReadStream = legStreams.ReadStream;
        WriteStream = legStreams.WriteStream;
      }
      var fs$ReadStream = fs19.ReadStream;
      if (fs$ReadStream) {
        ReadStream.prototype = Object.create(fs$ReadStream.prototype);
        ReadStream.prototype.open = ReadStream$open;
      }
      var fs$WriteStream = fs19.WriteStream;
      if (fs$WriteStream) {
        WriteStream.prototype = Object.create(fs$WriteStream.prototype);
        WriteStream.prototype.open = WriteStream$open;
      }
      Object.defineProperty(fs19, "ReadStream", {
        get: function() {
          return ReadStream;
        },
        set: function(val) {
          ReadStream = val;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(fs19, "WriteStream", {
        get: function() {
          return WriteStream;
        },
        set: function(val) {
          WriteStream = val;
        },
        enumerable: true,
        configurable: true
      });
      var FileReadStream = ReadStream;
      Object.defineProperty(fs19, "FileReadStream", {
        get: function() {
          return FileReadStream;
        },
        set: function(val) {
          FileReadStream = val;
        },
        enumerable: true,
        configurable: true
      });
      var FileWriteStream = WriteStream;
      Object.defineProperty(fs19, "FileWriteStream", {
        get: function() {
          return FileWriteStream;
        },
        set: function(val) {
          FileWriteStream = val;
        },
        enumerable: true,
        configurable: true
      });
      function ReadStream(path25, options) {
        if (this instanceof ReadStream)
          return fs$ReadStream.apply(this, arguments), this;
        else
          return ReadStream.apply(Object.create(ReadStream.prototype), arguments);
      }
      function ReadStream$open() {
        var that = this;
        open(that.path, that.flags, that.mode, function(err, fd) {
          if (err) {
            if (that.autoClose)
              that.destroy();
            that.emit("error", err);
          } else {
            that.fd = fd;
            that.emit("open", fd);
            that.read();
          }
        });
      }
      function WriteStream(path25, options) {
        if (this instanceof WriteStream)
          return fs$WriteStream.apply(this, arguments), this;
        else
          return WriteStream.apply(Object.create(WriteStream.prototype), arguments);
      }
      function WriteStream$open() {
        var that = this;
        open(that.path, that.flags, that.mode, function(err, fd) {
          if (err) {
            that.destroy();
            that.emit("error", err);
          } else {
            that.fd = fd;
            that.emit("open", fd);
          }
        });
      }
      function createReadStream(path25, options) {
        return new fs19.ReadStream(path25, options);
      }
      function createWriteStream(path25, options) {
        return new fs19.WriteStream(path25, options);
      }
      var fs$open = fs19.open;
      fs19.open = open;
      function open(path25, flags, mode, cb) {
        if (typeof mode === "function")
          cb = mode, mode = null;
        return go$open(path25, flags, mode, cb);
        function go$open(path26, flags2, mode2, cb2, startTime) {
          return fs$open(path26, flags2, mode2, function(err, fd) {
            if (err && (err.code === "EMFILE" || err.code === "ENFILE"))
              enqueue([go$open, [path26, flags2, mode2, cb2], err, startTime || Date.now(), Date.now()]);
            else {
              if (typeof cb2 === "function")
                cb2.apply(this, arguments);
            }
          });
        }
      }
      return fs19;
    }
    function enqueue(elem) {
      debug2("ENQUEUE", elem[0].name, elem[1]);
      fs18[gracefulQueue].push(elem);
      retry();
    }
    var retryTimer;
    function resetQueue() {
      var now = Date.now();
      for (var i = 0; i < fs18[gracefulQueue].length; ++i) {
        if (fs18[gracefulQueue][i].length > 2) {
          fs18[gracefulQueue][i][3] = now;
          fs18[gracefulQueue][i][4] = now;
        }
      }
      retry();
    }
    function retry() {
      clearTimeout(retryTimer);
      retryTimer = void 0;
      if (fs18[gracefulQueue].length === 0)
        return;
      var elem = fs18[gracefulQueue].shift();
      var fn = elem[0];
      var args = elem[1];
      var err = elem[2];
      var startTime = elem[3];
      var lastTime = elem[4];
      if (startTime === void 0) {
        debug2("RETRY", fn.name, args);
        fn.apply(null, args);
      } else if (Date.now() - startTime >= 6e4) {
        debug2("TIMEOUT", fn.name, args);
        var cb = args.pop();
        if (typeof cb === "function")
          cb.call(null, err);
      } else {
        var sinceAttempt = Date.now() - lastTime;
        var sinceStart = Math.max(lastTime - startTime, 1);
        var desiredDelay = Math.min(sinceStart * 1.2, 100);
        if (sinceAttempt >= desiredDelay) {
          debug2("RETRY", fn.name, args);
          fn.apply(null, args.concat([startTime]));
        } else {
          fs18[gracefulQueue].push(elem);
        }
      }
      if (retryTimer === void 0) {
        retryTimer = setTimeout(retry, 0);
      }
    }
  }
});

// node_modules/retry/lib/retry_operation.js
var require_retry_operation = __commonJS({
  "node_modules/retry/lib/retry_operation.js"(exports, module) {
    function RetryOperation(timeouts, options) {
      if (typeof options === "boolean") {
        options = { forever: options };
      }
      this._originalTimeouts = JSON.parse(JSON.stringify(timeouts));
      this._timeouts = timeouts;
      this._options = options || {};
      this._maxRetryTime = options && options.maxRetryTime || Infinity;
      this._fn = null;
      this._errors = [];
      this._attempts = 1;
      this._operationTimeout = null;
      this._operationTimeoutCb = null;
      this._timeout = null;
      this._operationStart = null;
      if (this._options.forever) {
        this._cachedTimeouts = this._timeouts.slice(0);
      }
    }
    module.exports = RetryOperation;
    RetryOperation.prototype.reset = function() {
      this._attempts = 1;
      this._timeouts = this._originalTimeouts;
    };
    RetryOperation.prototype.stop = function() {
      if (this._timeout) {
        clearTimeout(this._timeout);
      }
      this._timeouts = [];
      this._cachedTimeouts = null;
    };
    RetryOperation.prototype.retry = function(err) {
      if (this._timeout) {
        clearTimeout(this._timeout);
      }
      if (!err) {
        return false;
      }
      var currentTime = (/* @__PURE__ */ new Date()).getTime();
      if (err && currentTime - this._operationStart >= this._maxRetryTime) {
        this._errors.unshift(new Error("RetryOperation timeout occurred"));
        return false;
      }
      this._errors.push(err);
      var timeout = this._timeouts.shift();
      if (timeout === void 0) {
        if (this._cachedTimeouts) {
          this._errors.splice(this._errors.length - 1, this._errors.length);
          this._timeouts = this._cachedTimeouts.slice(0);
          timeout = this._timeouts.shift();
        } else {
          return false;
        }
      }
      var self = this;
      var timer = setTimeout(function() {
        self._attempts++;
        if (self._operationTimeoutCb) {
          self._timeout = setTimeout(function() {
            self._operationTimeoutCb(self._attempts);
          }, self._operationTimeout);
          if (self._options.unref) {
            self._timeout.unref();
          }
        }
        self._fn(self._attempts);
      }, timeout);
      if (this._options.unref) {
        timer.unref();
      }
      return true;
    };
    RetryOperation.prototype.attempt = function(fn, timeoutOps) {
      this._fn = fn;
      if (timeoutOps) {
        if (timeoutOps.timeout) {
          this._operationTimeout = timeoutOps.timeout;
        }
        if (timeoutOps.cb) {
          this._operationTimeoutCb = timeoutOps.cb;
        }
      }
      var self = this;
      if (this._operationTimeoutCb) {
        this._timeout = setTimeout(function() {
          self._operationTimeoutCb();
        }, self._operationTimeout);
      }
      this._operationStart = (/* @__PURE__ */ new Date()).getTime();
      this._fn(this._attempts);
    };
    RetryOperation.prototype.try = function(fn) {
      console.log("Using RetryOperation.try() is deprecated");
      this.attempt(fn);
    };
    RetryOperation.prototype.start = function(fn) {
      console.log("Using RetryOperation.start() is deprecated");
      this.attempt(fn);
    };
    RetryOperation.prototype.start = RetryOperation.prototype.try;
    RetryOperation.prototype.errors = function() {
      return this._errors;
    };
    RetryOperation.prototype.attempts = function() {
      return this._attempts;
    };
    RetryOperation.prototype.mainError = function() {
      if (this._errors.length === 0) {
        return null;
      }
      var counts = {};
      var mainError = null;
      var mainErrorCount = 0;
      for (var i = 0; i < this._errors.length; i++) {
        var error = this._errors[i];
        var message = error.message;
        var count = (counts[message] || 0) + 1;
        counts[message] = count;
        if (count >= mainErrorCount) {
          mainError = error;
          mainErrorCount = count;
        }
      }
      return mainError;
    };
  }
});

// node_modules/retry/lib/retry.js
var require_retry = __commonJS({
  "node_modules/retry/lib/retry.js"(exports) {
    var RetryOperation = require_retry_operation();
    exports.operation = function(options) {
      var timeouts = exports.timeouts(options);
      return new RetryOperation(timeouts, {
        forever: options && options.forever,
        unref: options && options.unref,
        maxRetryTime: options && options.maxRetryTime
      });
    };
    exports.timeouts = function(options) {
      if (options instanceof Array) {
        return [].concat(options);
      }
      var opts = {
        retries: 10,
        factor: 2,
        minTimeout: 1 * 1e3,
        maxTimeout: Infinity,
        randomize: false
      };
      for (var key2 in options) {
        opts[key2] = options[key2];
      }
      if (opts.minTimeout > opts.maxTimeout) {
        throw new Error("minTimeout is greater than maxTimeout");
      }
      var timeouts = [];
      for (var i = 0; i < opts.retries; i++) {
        timeouts.push(this.createTimeout(i, opts));
      }
      if (options && options.forever && !timeouts.length) {
        timeouts.push(this.createTimeout(i, opts));
      }
      timeouts.sort(function(a, b) {
        return a - b;
      });
      return timeouts;
    };
    exports.createTimeout = function(attempt, opts) {
      var random = opts.randomize ? Math.random() + 1 : 1;
      var timeout = Math.round(random * opts.minTimeout * Math.pow(opts.factor, attempt));
      timeout = Math.min(timeout, opts.maxTimeout);
      return timeout;
    };
    exports.wrap = function(obj, options, methods) {
      if (options instanceof Array) {
        methods = options;
        options = null;
      }
      if (!methods) {
        methods = [];
        for (var key2 in obj) {
          if (typeof obj[key2] === "function") {
            methods.push(key2);
          }
        }
      }
      for (var i = 0; i < methods.length; i++) {
        var method = methods[i];
        var original = obj[method];
        obj[method] = function retryWrapper(original2) {
          var op = exports.operation(options);
          var args = Array.prototype.slice.call(arguments, 1);
          var callback = args.pop();
          args.push(function(err) {
            if (op.retry(err)) {
              return;
            }
            if (err) {
              arguments[0] = op.mainError();
            }
            callback.apply(this, arguments);
          });
          op.attempt(function() {
            original2.apply(obj, args);
          });
        }.bind(obj, original);
        obj[method].options = options;
      }
    };
  }
});

// node_modules/retry/index.js
var require_retry2 = __commonJS({
  "node_modules/retry/index.js"(exports, module) {
    module.exports = require_retry();
  }
});

// node_modules/signal-exit/signals.js
var require_signals = __commonJS({
  "node_modules/signal-exit/signals.js"(exports, module) {
    module.exports = [
      "SIGABRT",
      "SIGALRM",
      "SIGHUP",
      "SIGINT",
      "SIGTERM"
    ];
    if (process.platform !== "win32") {
      module.exports.push(
        "SIGVTALRM",
        "SIGXCPU",
        "SIGXFSZ",
        "SIGUSR2",
        "SIGTRAP",
        "SIGSYS",
        "SIGQUIT",
        "SIGIOT"
        // should detect profiler and enable/disable accordingly.
        // see #21
        // 'SIGPROF'
      );
    }
    if (process.platform === "linux") {
      module.exports.push(
        "SIGIO",
        "SIGPOLL",
        "SIGPWR",
        "SIGSTKFLT",
        "SIGUNUSED"
      );
    }
  }
});

// node_modules/signal-exit/index.js
var require_signal_exit = __commonJS({
  "node_modules/signal-exit/index.js"(exports, module) {
    var process2 = global.process;
    var processOk = function(process3) {
      return process3 && typeof process3 === "object" && typeof process3.removeListener === "function" && typeof process3.emit === "function" && typeof process3.reallyExit === "function" && typeof process3.listeners === "function" && typeof process3.kill === "function" && typeof process3.pid === "number" && typeof process3.on === "function";
    };
    if (!processOk(process2)) {
      module.exports = function() {
        return function() {
        };
      };
    } else {
      assert = __require("assert");
      signals = require_signals();
      isWin = /^win/i.test(process2.platform);
      EE = __require("events");
      if (typeof EE !== "function") {
        EE = EE.EventEmitter;
      }
      if (process2.__signal_exit_emitter__) {
        emitter = process2.__signal_exit_emitter__;
      } else {
        emitter = process2.__signal_exit_emitter__ = new EE();
        emitter.count = 0;
        emitter.emitted = {};
      }
      if (!emitter.infinite) {
        emitter.setMaxListeners(Infinity);
        emitter.infinite = true;
      }
      module.exports = function(cb, opts) {
        if (!processOk(global.process)) {
          return function() {
          };
        }
        assert.equal(typeof cb, "function", "a callback must be provided for exit handler");
        if (loaded === false) {
          load();
        }
        var ev = "exit";
        if (opts && opts.alwaysLast) {
          ev = "afterexit";
        }
        var remove = function() {
          emitter.removeListener(ev, cb);
          if (emitter.listeners("exit").length === 0 && emitter.listeners("afterexit").length === 0) {
            unload();
          }
        };
        emitter.on(ev, cb);
        return remove;
      };
      unload = function unload2() {
        if (!loaded || !processOk(global.process)) {
          return;
        }
        loaded = false;
        signals.forEach(function(sig) {
          try {
            process2.removeListener(sig, sigListeners[sig]);
          } catch (er) {
          }
        });
        process2.emit = originalProcessEmit;
        process2.reallyExit = originalProcessReallyExit;
        emitter.count -= 1;
      };
      module.exports.unload = unload;
      emit = function emit2(event, code, signal) {
        if (emitter.emitted[event]) {
          return;
        }
        emitter.emitted[event] = true;
        emitter.emit(event, code, signal);
      };
      sigListeners = {};
      signals.forEach(function(sig) {
        sigListeners[sig] = function listener() {
          if (!processOk(global.process)) {
            return;
          }
          var listeners = process2.listeners(sig);
          if (listeners.length === emitter.count) {
            unload();
            emit("exit", null, sig);
            emit("afterexit", null, sig);
            if (isWin && sig === "SIGHUP") {
              sig = "SIGINT";
            }
            process2.kill(process2.pid, sig);
          }
        };
      });
      module.exports.signals = function() {
        return signals;
      };
      loaded = false;
      load = function load2() {
        if (loaded || !processOk(global.process)) {
          return;
        }
        loaded = true;
        emitter.count += 1;
        signals = signals.filter(function(sig) {
          try {
            process2.on(sig, sigListeners[sig]);
            return true;
          } catch (er) {
            return false;
          }
        });
        process2.emit = processEmit;
        process2.reallyExit = processReallyExit;
      };
      module.exports.load = load;
      originalProcessReallyExit = process2.reallyExit;
      processReallyExit = function processReallyExit2(code) {
        if (!processOk(global.process)) {
          return;
        }
        process2.exitCode = code || /* istanbul ignore next */
        0;
        emit("exit", process2.exitCode, null);
        emit("afterexit", process2.exitCode, null);
        originalProcessReallyExit.call(process2, process2.exitCode);
      };
      originalProcessEmit = process2.emit;
      processEmit = function processEmit2(ev, arg) {
        if (ev === "exit" && processOk(global.process)) {
          if (arg !== void 0) {
            process2.exitCode = arg;
          }
          var ret = originalProcessEmit.apply(this, arguments);
          emit("exit", process2.exitCode, null);
          emit("afterexit", process2.exitCode, null);
          return ret;
        } else {
          return originalProcessEmit.apply(this, arguments);
        }
      };
    }
    var assert;
    var signals;
    var isWin;
    var EE;
    var emitter;
    var unload;
    var emit;
    var sigListeners;
    var loaded;
    var load;
    var originalProcessReallyExit;
    var processReallyExit;
    var originalProcessEmit;
    var processEmit;
  }
});

// node_modules/proper-lockfile/lib/mtime-precision.js
var require_mtime_precision = __commonJS({
  "node_modules/proper-lockfile/lib/mtime-precision.js"(exports, module) {
    "use strict";
    var cacheSymbol = /* @__PURE__ */ Symbol();
    function probe(file, fs18, callback) {
      const cachedPrecision = fs18[cacheSymbol];
      if (cachedPrecision) {
        return fs18.stat(file, (err, stat3) => {
          if (err) {
            return callback(err);
          }
          callback(null, stat3.mtime, cachedPrecision);
        });
      }
      const mtime = new Date(Math.ceil(Date.now() / 1e3) * 1e3 + 5);
      fs18.utimes(file, mtime, mtime, (err) => {
        if (err) {
          return callback(err);
        }
        fs18.stat(file, (err2, stat3) => {
          if (err2) {
            return callback(err2);
          }
          const precision = stat3.mtime.getTime() % 1e3 === 0 ? "s" : "ms";
          Object.defineProperty(fs18, cacheSymbol, { value: precision });
          callback(null, stat3.mtime, precision);
        });
      });
    }
    function getMtime(precision) {
      let now = Date.now();
      if (precision === "s") {
        now = Math.ceil(now / 1e3) * 1e3;
      }
      return new Date(now);
    }
    module.exports.probe = probe;
    module.exports.getMtime = getMtime;
  }
});

// node_modules/proper-lockfile/lib/lockfile.js
var require_lockfile = __commonJS({
  "node_modules/proper-lockfile/lib/lockfile.js"(exports, module) {
    "use strict";
    var path25 = __require("path");
    var fs18 = require_graceful_fs();
    var retry = require_retry2();
    var onExit = require_signal_exit();
    var mtimePrecision = require_mtime_precision();
    var locks = {};
    function getLockFile(file, options) {
      return options.lockfilePath || `${file}.lock`;
    }
    function resolveCanonicalPath(file, options, callback) {
      if (!options.realpath) {
        return callback(null, path25.resolve(file));
      }
      options.fs.realpath(file, callback);
    }
    function acquireLock(file, options, callback) {
      const lockfilePath = getLockFile(file, options);
      options.fs.mkdir(lockfilePath, (err) => {
        if (!err) {
          return mtimePrecision.probe(lockfilePath, options.fs, (err2, mtime, mtimePrecision2) => {
            if (err2) {
              options.fs.rmdir(lockfilePath, () => {
              });
              return callback(err2);
            }
            callback(null, mtime, mtimePrecision2);
          });
        }
        if (err.code !== "EEXIST") {
          return callback(err);
        }
        if (options.stale <= 0) {
          return callback(Object.assign(new Error("Lock file is already being held"), { code: "ELOCKED", file }));
        }
        options.fs.stat(lockfilePath, (err2, stat3) => {
          if (err2) {
            if (err2.code === "ENOENT") {
              return acquireLock(file, { ...options, stale: 0 }, callback);
            }
            return callback(err2);
          }
          if (!isLockStale(stat3, options)) {
            return callback(Object.assign(new Error("Lock file is already being held"), { code: "ELOCKED", file }));
          }
          removeLock(file, options, (err3) => {
            if (err3) {
              return callback(err3);
            }
            acquireLock(file, { ...options, stale: 0 }, callback);
          });
        });
      });
    }
    function isLockStale(stat3, options) {
      return stat3.mtime.getTime() < Date.now() - options.stale;
    }
    function removeLock(file, options, callback) {
      options.fs.rmdir(getLockFile(file, options), (err) => {
        if (err && err.code !== "ENOENT") {
          return callback(err);
        }
        callback();
      });
    }
    function updateLock(file, options) {
      const lock2 = locks[file];
      if (lock2.updateTimeout) {
        return;
      }
      lock2.updateDelay = lock2.updateDelay || options.update;
      lock2.updateTimeout = setTimeout(() => {
        lock2.updateTimeout = null;
        options.fs.stat(lock2.lockfilePath, (err, stat3) => {
          const isOverThreshold = lock2.lastUpdate + options.stale < Date.now();
          if (err) {
            if (err.code === "ENOENT" || isOverThreshold) {
              return setLockAsCompromised(file, lock2, Object.assign(err, { code: "ECOMPROMISED" }));
            }
            lock2.updateDelay = 1e3;
            return updateLock(file, options);
          }
          const isMtimeOurs = lock2.mtime.getTime() === stat3.mtime.getTime();
          if (!isMtimeOurs) {
            return setLockAsCompromised(
              file,
              lock2,
              Object.assign(
                new Error("Unable to update lock within the stale threshold"),
                { code: "ECOMPROMISED" }
              )
            );
          }
          const mtime = mtimePrecision.getMtime(lock2.mtimePrecision);
          options.fs.utimes(lock2.lockfilePath, mtime, mtime, (err2) => {
            const isOverThreshold2 = lock2.lastUpdate + options.stale < Date.now();
            if (lock2.released) {
              return;
            }
            if (err2) {
              if (err2.code === "ENOENT" || isOverThreshold2) {
                return setLockAsCompromised(file, lock2, Object.assign(err2, { code: "ECOMPROMISED" }));
              }
              lock2.updateDelay = 1e3;
              return updateLock(file, options);
            }
            lock2.mtime = mtime;
            lock2.lastUpdate = Date.now();
            lock2.updateDelay = null;
            updateLock(file, options);
          });
        });
      }, lock2.updateDelay);
      if (lock2.updateTimeout.unref) {
        lock2.updateTimeout.unref();
      }
    }
    function setLockAsCompromised(file, lock2, err) {
      lock2.released = true;
      if (lock2.updateTimeout) {
        clearTimeout(lock2.updateTimeout);
      }
      if (locks[file] === lock2) {
        delete locks[file];
      }
      lock2.options.onCompromised(err);
    }
    function lock(file, options, callback) {
      options = {
        stale: 1e4,
        update: null,
        realpath: true,
        retries: 0,
        fs: fs18,
        onCompromised: (err) => {
          throw err;
        },
        ...options
      };
      options.retries = options.retries || 0;
      options.retries = typeof options.retries === "number" ? { retries: options.retries } : options.retries;
      options.stale = Math.max(options.stale || 0, 2e3);
      options.update = options.update == null ? options.stale / 2 : options.update || 0;
      options.update = Math.max(Math.min(options.update, options.stale / 2), 1e3);
      resolveCanonicalPath(file, options, (err, file2) => {
        if (err) {
          return callback(err);
        }
        const operation = retry.operation(options.retries);
        operation.attempt(() => {
          acquireLock(file2, options, (err2, mtime, mtimePrecision2) => {
            if (operation.retry(err2)) {
              return;
            }
            if (err2) {
              return callback(operation.mainError());
            }
            const lock2 = locks[file2] = {
              lockfilePath: getLockFile(file2, options),
              mtime,
              mtimePrecision: mtimePrecision2,
              options,
              lastUpdate: Date.now()
            };
            updateLock(file2, options);
            callback(null, (releasedCallback) => {
              if (lock2.released) {
                return releasedCallback && releasedCallback(Object.assign(new Error("Lock is already released"), { code: "ERELEASED" }));
              }
              unlock(file2, { ...options, realpath: false }, releasedCallback);
            });
          });
        });
      });
    }
    function unlock(file, options, callback) {
      options = {
        fs: fs18,
        realpath: true,
        ...options
      };
      resolveCanonicalPath(file, options, (err, file2) => {
        if (err) {
          return callback(err);
        }
        const lock2 = locks[file2];
        if (!lock2) {
          return callback(Object.assign(new Error("Lock is not acquired/owned by you"), { code: "ENOTACQUIRED" }));
        }
        lock2.updateTimeout && clearTimeout(lock2.updateTimeout);
        lock2.released = true;
        delete locks[file2];
        removeLock(file2, options, callback);
      });
    }
    function check(file, options, callback) {
      options = {
        stale: 1e4,
        realpath: true,
        fs: fs18,
        ...options
      };
      options.stale = Math.max(options.stale || 0, 2e3);
      resolveCanonicalPath(file, options, (err, file2) => {
        if (err) {
          return callback(err);
        }
        options.fs.stat(getLockFile(file2, options), (err2, stat3) => {
          if (err2) {
            return err2.code === "ENOENT" ? callback(null, false) : callback(err2);
          }
          return callback(null, !isLockStale(stat3, options));
        });
      });
    }
    function getLocks() {
      return locks;
    }
    onExit(() => {
      for (const file in locks) {
        const options = locks[file].options;
        try {
          options.fs.rmdirSync(getLockFile(file, options));
        } catch (e) {
        }
      }
    });
    module.exports.lock = lock;
    module.exports.unlock = unlock;
    module.exports.check = check;
    module.exports.getLocks = getLocks;
  }
});

// node_modules/proper-lockfile/lib/adapter.js
var require_adapter = __commonJS({
  "node_modules/proper-lockfile/lib/adapter.js"(exports, module) {
    "use strict";
    var fs18 = require_graceful_fs();
    function createSyncFs(fs19) {
      const methods = ["mkdir", "realpath", "stat", "rmdir", "utimes"];
      const newFs = { ...fs19 };
      methods.forEach((method) => {
        newFs[method] = (...args) => {
          const callback = args.pop();
          let ret;
          try {
            ret = fs19[`${method}Sync`](...args);
          } catch (err) {
            return callback(err);
          }
          callback(null, ret);
        };
      });
      return newFs;
    }
    function toPromise(method) {
      return (...args) => new Promise((resolve, reject) => {
        args.push((err, result) => {
          if (err) {
            reject(err);
          } else {
            resolve(result);
          }
        });
        method(...args);
      });
    }
    function toSync(method) {
      return (...args) => {
        let err;
        let result;
        args.push((_err, _result) => {
          err = _err;
          result = _result;
        });
        method(...args);
        if (err) {
          throw err;
        }
        return result;
      };
    }
    function toSyncOptions(options) {
      options = { ...options };
      options.fs = createSyncFs(options.fs || fs18);
      if (typeof options.retries === "number" && options.retries > 0 || options.retries && typeof options.retries.retries === "number" && options.retries.retries > 0) {
        throw Object.assign(new Error("Cannot use retries with the sync api"), { code: "ESYNC" });
      }
      return options;
    }
    module.exports = {
      toPromise,
      toSync,
      toSyncOptions
    };
  }
});

// node_modules/proper-lockfile/index.js
var require_proper_lockfile = __commonJS({
  "node_modules/proper-lockfile/index.js"(exports, module) {
    "use strict";
    var lockfile2 = require_lockfile();
    var { toPromise, toSync, toSyncOptions } = require_adapter();
    async function lock(file, options) {
      const release = await toPromise(lockfile2.lock)(file, options);
      return toPromise(release);
    }
    function lockSync(file, options) {
      const release = toSync(lockfile2.lock)(file, toSyncOptions(options));
      return toSync(release);
    }
    function unlock(file, options) {
      return toPromise(lockfile2.unlock)(file, options);
    }
    function unlockSync(file, options) {
      return toSync(lockfile2.unlock)(file, toSyncOptions(options));
    }
    function check(file, options) {
      return toPromise(lockfile2.check)(file, options);
    }
    function checkSync(file, options) {
      return toSync(lockfile2.check)(file, toSyncOptions(options));
    }
    module.exports = lock;
    module.exports.lock = lock;
    module.exports.unlock = unlock;
    module.exports.lockSync = lockSync;
    module.exports.unlockSync = unlockSync;
    module.exports.check = check;
    module.exports.checkSync = checkSync;
  }
});

// src/server/index.ts
import { execFile as execFile6, spawn } from "node:child_process";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, openSync } from "node:fs";
import os2 from "node:os";
import path24 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/server/store.ts
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync as readFileSync2,
  renameSync,
  statSync as statSync2,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { randomUUID } from "node:crypto";
import path2 from "node:path";

// src/server/lifecycle.ts
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
function resolvePluginDir() {
  const candidates = ["../../plugin/", "../../"];
  for (const rel of candidates) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(path.join(dir, "bin", "console-launch.sh"))) return dir;
  }
  return fileURLToPath(new URL("../../", import.meta.url));
}
var PLUGIN_DIR = resolvePluginDir();
var LAUNCH_SCRIPT = path.join(PLUGIN_DIR, "bin", "console-launch.sh");
var RESTART_SCRIPT = path.join(PLUGIN_DIR, "bin", "console-restart.sh");
var HINT_SCRIPT = path.join(PLUGIN_DIR, "bin", "console-hint.sh");
function teamNameFromSessionId(sessionId) {
  if (!sessionId || sessionId.length < 8) return "";
  return `session-${sessionId.slice(0, 8)}`;
}
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}
function sparePidsFrom(psOutput) {
  const spares = /* @__PURE__ */ new Set();
  for (const line of psOutput.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m && m[2].includes("bg-spare")) spares.add(Number(m[1]));
  }
  return spares;
}
async function recycledSpares(pids) {
  const wanted = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (wanted.length === 0) return /* @__PURE__ */ new Set();
  try {
    const { stdout } = await execFileAsync("ps", ["-p", wanted.join(","), "-o", "pid=,command="]);
    return sparePidsFrom(stdout);
  } catch {
    return /* @__PURE__ */ new Set();
  }
}

// src/server/log.ts
var DEBUG_ON = process.env.OCTO_DEBUG === "1" || process.env.OCTO_DEBUG === "true";
function describe(err) {
  if (err instanceof Error) return err.stack ?? `${err.name}: ${err.message}`;
  return String(err);
}
function logError(scope, err) {
  try {
    console.error(`[octo] ${scope}: ${describe(err)}`);
  } catch {
  }
}
function logInfo(message) {
  try {
    console.error(`[octo] ${message}`);
  } catch {
  }
}
function debug(scope, message) {
  if (!DEBUG_ON) return;
  try {
    console.error(`[octo:debug] ${scope}: ${message}`);
  } catch {
  }
}

// src/shared/catalog.json
var catalog_default = {
  version: "2.1.231",
  outputReserve: 2e4,
  compactHeadroom: 13e3,
  fallbackModel: "claude-opus-5-5",
  fallbackWindow: 2e5,
  aliases: {
    opus: "claude-opus-5-5",
    sonnet: "claude-sonnet-5-5",
    haiku: "claude-haiku-5-5"
  },
  models: {
    "claude-fable-5-1": {
      window: 1e6,
      pricing: { input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cacheRead: 0.25, webSearch: 0.01 }
    },
    "claude-fable-5": {
      window: 1e6,
      pricing: { input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cacheRead: 1, webSearch: 0.01 }
    },
    "claude-opus-5-5": {
      window: 1e6,
      pricing: { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, webSearch: 0.01 }
    },
    "claude-opus-5": {
      window: 1e6,
      pricing: { input: 5, output: 25, cacheWrite5m: 6.25, cacheWrite1h: 10, cacheRead: 0.5, webSearch: 0.01 }
    },
    "claude-sonnet-5-5": {
      window: 1e6,
      pricing: { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.2, webSearch: 0.01 }
    },
    "claude-sonnet-5": {
      window: 1e6,
      pricing: { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.2, webSearch: 0.01 }
    },
    "claude-haiku-5-5": {
      window: 1e6,
      pricing: { input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, webSearch: 0.01 },
      longPrompt: {
        over: 1e5,
        pricing: { input: 0.5, output: 2.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05, webSearch: 0.01 }
      }
    },
    "claude-haiku-4-5": {
      window: 2e5,
      pricing: { input: 1, output: 5, cacheWrite5m: 1.25, cacheWrite1h: 2, cacheRead: 0.1, webSearch: 0.01 }
    }
  }
};

// src/shared/catalog.ts
var catalog = catalog_default;
function compactAtFor(window) {
  return window - catalog.outputReserve - catalog.compactHeadroom;
}
function normalise(raw) {
  const lower = raw.trim().toLowerCase();
  const noWindowSuffix = lower.replace(/\[1m\]$/, "");
  const undated = noWindowSuffix.replace(/-\d{8}$/, "");
  return catalog.aliases[undated] ?? undated;
}
function resolveModel(raw) {
  const canonical = raw ? normalise(raw) : "";
  const entry = catalog.models[canonical];
  if (entry) {
    return {
      canonical,
      window: entry.window,
      compactAt: compactAtFor(entry.window),
      pricing: entry.pricing,
      approximate: false
    };
  }
  const family = catalog.models[canonical.replace(/-\d+$/, "")];
  if (family) {
    return {
      canonical,
      window: family.window,
      compactAt: compactAtFor(family.window),
      pricing: family.pricing,
      approximate: true
    };
  }
  return {
    canonical: canonical || "unknown",
    window: catalog.fallbackWindow,
    compactAt: compactAtFor(catalog.fallbackWindow),
    pricing: catalog.models[catalog.fallbackModel].pricing,
    approximate: true
  };
}
function isPriced(raw) {
  const canonical = raw ? normalise(raw) : "";
  if (canonical === "" || /(^|[./])claude/.test(canonical)) return true;
  return catalog.models[canonical] !== void 0 || catalog.models[canonical.replace(/-\d+$/, "")] !== void 0;
}
function pricingFor(raw, promptTokens) {
  return longPromptPricing(raw, promptTokens) ?? resolveModel(raw).pricing;
}
function longPromptOf(raw) {
  return catalog.models[resolveModel(raw).canonical]?.longPrompt;
}
function longPromptPricing(raw, promptTokens) {
  const long = longPromptOf(raw);
  return long && promptTokens > long.over ? long.pricing : void 0;
}

// src/shared/usage.ts
function usageRecordsOf(records) {
  const out = [];
  for (const r of records) {
    if (r.type !== "assistant") continue;
    const usage = r.message?.usage;
    if (!usage) continue;
    out.push({
      messageId: r.message?.id ?? r.uuid ?? "",
      model: r.message?.model ?? "",
      usage
    });
  }
  return out;
}
function tokensOf(records) {
  let sum = 0;
  for (const r of records) {
    sum += (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0);
  }
  return sum;
}
function dedupeUsage(records) {
  const best = /* @__PURE__ */ new Map();
  for (const record of records) {
    const previous = best.get(record.messageId);
    if (!previous || record.usage.output_tokens > previous.usage.output_tokens) {
      best.set(record.messageId, record);
    }
  }
  return [...best.values()];
}
function costOf(usage, tier) {
  const created = usage.cache_creation_input_tokens ?? 0;
  const oneHour = Math.min(usage.cache_creation?.ephemeral_1h_input_tokens ?? 0, created);
  const cacheCreation = (oneHour * tier.cacheWrite1h + (created - oneHour) * tier.cacheWrite5m) / 1e6;
  return usage.input_tokens * tier.input / 1e6 + usage.output_tokens * tier.output / 1e6 + (usage.cache_read_input_tokens ?? 0) * tier.cacheRead / 1e6 + cacheCreation + (usage.server_tool_use?.web_search_requests ?? 0) * tier.webSearch;
}
function totalCost(records) {
  let sum = 0;
  for (const record of dedupeUsage(records)) {
    if (!isPriced(record.model)) continue;
    sum += costOf(record.usage, pricingFor(record.model, promptTokensOf(record.usage)));
  }
  return sum;
}
function isPartialTotal(records) {
  const carries = (r) => tokensOf([r]) > 0;
  return records.some((r) => !isPriced(r.model) && carries(r)) && records.some((r) => isPriced(r.model) && carries(r));
}
function promptTokensOf(usage) {
  return usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}
function contextOccupancy(records) {
  let lastBoundary = -1;
  for (let i = 0; i < records.length; i++) {
    if (records[i].type === "system" && records[i].subtype === "compact_boundary") lastBoundary = i;
  }
  const after = lastBoundary === -1 ? records : records.slice(lastBoundary + 1);
  const assistants = after.filter(
    (r) => r.type === "assistant" && r.isApiErrorMessage !== true && r.message?.usage
  );
  const own = assistants.filter((r) => r.isSidechain !== true);
  const pool = own.length > 0 ? own : assistants;
  const last = pool[pool.length - 1];
  if (!last) {
    return lastBoundary === -1 ? 0 : records[lastBoundary].compactMetadata?.postTokens ?? 0;
  }
  const usage = last.message.usage;
  return usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}

// src/shared/cost.ts
function splitTok(records) {
  const split = noTokens();
  for (const { model, usage } of dedupeUsage([...records])) {
    addUsage(split, usage);
    const prompt = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    if (longPromptPricing(model, prompt)) addUsage(split.longPrompt ??= noTokens(), usage);
  }
  return split;
}
function noTokens() {
  return { in: 0, out: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 };
}
function addUsage(into, usage) {
  const created = usage.cache_creation_input_tokens ?? 0;
  into.in += usage.input_tokens ?? 0;
  into.out += usage.output_tokens ?? 0;
  into.cacheWrite += created;
  into.cacheWrite1h += Math.min(usage.cache_creation?.ephemeral_1h_input_tokens ?? 0, created);
  into.cacheRead += usage.cache_read_input_tokens ?? 0;
}
function addSplits(a, b) {
  const sum = {
    in: a.in + b.in,
    out: a.out + b.out,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
    cacheRead: a.cacheRead + b.cacheRead
  };
  if (a.longPrompt || b.longPrompt) {
    sum.longPrompt = addSplits(a.longPrompt ?? noTokens(), b.longPrompt ?? noTokens());
  }
  return sum;
}

// src/shared/where.ts
var EDITED_CAP = 20;
var emptyFacts = () => ({ edited: [] });
var EDIT_TOOLS = /* @__PURE__ */ new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
var ABSOLUTE = /^(\/|[A-Za-z]:[\\/])/;
var folderOf = (file) => {
  const at = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return at <= 0 ? file.slice(0, at + 1) || "/" : file.slice(0, at);
};
function touchOf(rec) {
  const cwd = typeof rec.cwd === "string" && rec.cwd !== "" ? rec.cwd : void 0;
  const edited = [];
  const content = rec.message?.content;
  if (rec.type === "assistant" && Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      const b = block;
      if (b.type !== "tool_use" || !b.name || !EDIT_TOOLS.has(b.name)) continue;
      const input = b.input && typeof b.input === "object" ? b.input : {};
      const file = input.file_path ?? input.notebook_path;
      if (typeof file === "string" && ABSOLUTE.test(file)) edited.push(folderOf(file));
    }
  }
  return { ...cwd ? { cwd } : {}, edited };
}
function foldFacts(facts, records) {
  for (const rec of records) {
    const touched = touchOf(rec);
    if (touched.cwd) facts.cwd = touched.cwd;
    for (const folder of touched.edited) {
      const at = facts.edited.indexOf(folder);
      if (at !== -1) facts.edited.splice(at, 1);
      facts.edited.push(folder);
      if (facts.edited.length > EDITED_CAP) facts.edited.shift();
    }
  }
}
function whereOf(facts, sessionFolder, repoOf) {
  const edited = facts?.edited ?? [];
  let folder;
  let source;
  if (edited.length > 0) {
    folder = edited[edited.length - 1];
    source = "edited";
  } else if (facts?.cwd) {
    folder = facts.cwd;
    source = "reported";
  } else if (sessionFolder) {
    folder = sessionFolder;
    source = "inherited";
  } else return void 0;
  const repo = repoOf(folder);
  const seen = new Set(repo ? [repo.key] : []);
  const also = [];
  for (const f of [...edited].reverse()) {
    const other = repoOf(f);
    if (!other || seen.has(other.key)) continue;
    seen.add(other.key);
    also.push(other);
  }
  return { folder, ...repo ? { repo } : {}, source, also };
}

// src/shared/work.ts
var WORK_CAP = 120;
var NOT_REPORTED = "not reported yet";
var tidy = (s) => (s ?? "").replace(/\s+/g, " ").trim();
var cap = (s) => s.length > WORK_CAP ? `${s.slice(0, WORK_CAP - 1)}\u2026` : s;
function workOf(parts) {
  const tool = tidy(parts.tool) || void 0;
  const beside = tool ? { tool } : {};
  const task = tidy(parts.task);
  if (task) return { text: cap(task), source: "task", ...beside };
  const dispatched = tidy(parts.dispatched);
  if (dispatched) return { text: cap(dispatched), source: "dispatched", ...beside };
  const prompt = tidy(parts.prompt);
  if (prompt) return { text: cap(prompt), source: "prompt", ...beside };
  if (parts.unreported) return { text: NOT_REPORTED, source: "unreported", ...beside };
  return void 0;
}

// src/shared/subagents.ts
var SUBAGENT_SUMMARY_CAP = 400;
var SUBAGENT_TOOLS = /* @__PURE__ */ new Set(["Task", "Agent"]);
function blocksOf(rec) {
  const content = rec.message?.content;
  return Array.isArray(content) ? content.filter((b) => b && typeof b === "object") : [];
}
function dispatchIdsOf(rec) {
  if (rec.type !== "assistant") return [];
  return blocksOf(rec).flatMap(
    (b) => b.type === "tool_use" && SUBAGENT_TOOLS.has(b.name ?? "") && typeof b.id === "string" ? [b.id] : []
  );
}
function resultIdsOf(rec) {
  if (rec.type !== "user") return [];
  return blocksOf(rec).flatMap(
    (b) => b.type === "tool_result" && typeof b.tool_use_id === "string" ? [b.tool_use_id] : []
  );
}
function emptySubagentFold() {
  return {
    records: 0,
    toolCalls: 0,
    contextTokens: 0,
    usage: /* @__PURE__ */ new Map(),
    spawns: [],
    at: /* @__PURE__ */ new Map(),
    where: emptyFacts()
  };
}
function digestOf(fold) {
  return {
    records: fold.records,
    startedAt: fold.startedAt,
    lastAt: fold.lastAt,
    tokens: tokensOf([...fold.usage.values()]),
    costUsd: totalCost([...fold.usage.values()]),
    tokenSplit: splitTok([...fold.usage.values()]),
    toolCalls: fold.toolCalls,
    contextTokens: fold.contextTokens,
    summary: fold.summary,
    spawns: fold.spawns,
    // A copy: the fold keeps mutating, and a published digest must not move with it.
    ...fold.where.cwd !== void 0 || fold.where.edited.length > 0 ? { where: { ...fold.where.cwd !== void 0 ? { cwd: fold.where.cwd } : {}, edited: [...fold.where.edited] } } : {}
  };
}
function cap2(s) {
  if (s.length <= SUBAGENT_SUMMARY_CAP) return s;
  return `${s.slice(0, SUBAGENT_SUMMARY_CAP - 1).replace(/[\uD800-\uDBFF]$/, "")}\u2026`;
}
function flatten(content) {
  if (typeof content === "string") return content.replace(/\s+/g, " ").trim();
  if (Array.isArray(content)) {
    return content.map((block) => {
      if (block && typeof block === "object") {
        const text = block.text;
        if (typeof text === "string") return text;
      }
      return "";
    }).join(" ").replace(/\s+/g, " ").trim();
  }
  return "";
}
function str(value) {
  return typeof value === "string" && value !== "" ? value : void 0;
}
var NOTIFICATION = /<task-notification>([\s\S]*?)<\/task-notification>/;
var NOTIFIED_TOOL_USE = /<tool-use-id>([\s\S]*?)<\/tool-use-id>/g;
var NOTIFIED_TASK_ID = /<task-id>([\s\S]*?)<\/task-id>/g;
var NOTIFIED_STATUS = /<status>([\s\S]*?)<\/status>/;
var NOTIFIED_SUMMARY = /<summary>([\s\S]*?)<\/summary>/;
function notificationsOf(rec) {
  const content = rec.message?.content;
  const text = typeof content === "string" ? content : rec.attachment?.prompt;
  if (typeof text !== "string" || !text.includes("<task-notification>")) return [];
  const body = NOTIFICATION.exec(text)?.[1];
  if (!body) return [];
  const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
  if (Number.isNaN(ts)) return [];
  const status = NOTIFIED_STATUS.exec(body)?.[1]?.trim();
  const summary = str(NOTIFIED_SUMMARY.exec(body)?.[1]?.trim());
  const toolUseIds = [...body.matchAll(NOTIFIED_TOOL_USE)].map((m) => str(m[1]?.trim())).filter(Boolean);
  const taskIds = [...body.matchAll(NOTIFIED_TASK_ID)].map((m) => str(m[1]?.trim())).filter(Boolean);
  const named = toolUseIds.length ? toolUseIds.map((id) => ({ toolUseId: id })) : taskIds.map((id) => ({ toolUseId: "", agentId: id }));
  return named.map(({ toolUseId, agentId }) => ({
    kind: "update",
    toolUseId,
    ...agentId ? { agentId } : {},
    returnedAt: ts,
    ...summary ? { returnedSummary: cap2(summary) } : {},
    // `completed` is the ordinary outcome; `stopped`, `killed` and `failed` are
    // the runtime saying it did not, so they are reported rather than smoothed.
    ...status !== void 0 && status !== "completed" ? { failed: true } : {}
  }));
}
function spawnEventsOf(rec) {
  const events = [];
  events.push(...notificationsOf(rec));
  const content = rec.message?.content;
  if (!Array.isArray(content)) return events;
  const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
  if (Number.isNaN(ts)) return events;
  const raw = rec.toolUseResult;
  const result = raw && typeof raw === "object" ? raw : void 0;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block;
    if (rec.type === "assistant" && b.type === "tool_use" && SUBAGENT_TOOLS.has(b.name ?? "")) {
      if (typeof b.id !== "string" || !rec.uuid) continue;
      const input = b.input && typeof b.input === "object" ? b.input : {};
      const spawn2 = { toolUseId: b.id, siblingGroup: rec.uuid, queuedAt: ts };
      const name = str(input.name);
      const description = str(input.description);
      const agentType = str(input.subagent_type);
      const model = str(input.model);
      if (name) spawn2.name = name;
      if (description) spawn2.description = description;
      if (agentType) spawn2.agentType = agentType;
      if (model) spawn2.model = model;
      events.push({ kind: "dispatch", spawn: spawn2 });
    } else if (rec.type === "user" && b.type === "tool_result" && typeof b.tool_use_id === "string") {
      if (result?.status === "teammate_spawned" || typeof result?.teammate_id === "string" || typeof result?.runId === "string") {
        events.push({ kind: "retract", toolUseId: b.tool_use_id });
        continue;
      }
      const agentId = str(result?.agentId);
      const launched = result?.status === "async_launched" || result?.isAsync === true;
      events.push({
        kind: "update",
        toolUseId: b.tool_use_id,
        ...agentId ? { agentId } : {},
        ...launched ? {} : { returnedAt: ts, content: b.content, failed: b.is_error === true }
      });
    }
  }
  return events;
}
function applySpawnEvents(fold, events) {
  for (const event of events) {
    if (event.kind === "dispatch") {
      if (fold.at.has(event.spawn.toolUseId)) continue;
      fold.at.set(event.spawn.toolUseId, fold.spawns.length);
      fold.spawns.push(event.spawn);
      continue;
    }
    if (event.kind === "retract") {
      const gone = fold.at.get(event.toolUseId);
      if (gone === void 0) continue;
      fold.spawns.splice(gone, 1);
      fold.at.clear();
      fold.spawns.forEach((s, i) => fold.at.set(s.toolUseId, i));
      continue;
    }
    const at = fold.at.get(event.toolUseId) ?? (event.agentId !== void 0 ? fold.spawns.findIndex((sp) => sp.agentId === event.agentId) : -1);
    if (at === void 0 || at < 0) continue;
    const spawn2 = fold.spawns[at];
    if (event.agentId) spawn2.agentId = event.agentId;
    if (event.returnedAt !== void 0) spawn2.returnedAt = event.returnedAt;
    if (event.failed) spawn2.failed = true;
    const summary = event.returnedSummary ?? (event.content === void 0 ? void 0 : flatten(event.content));
    if (summary) spawn2.returnedSummary = cap2(summary);
  }
}
function bearsContext(rec) {
  if (rec.type === "system") return rec.subtype === "compact_boundary";
  return rec.type === "assistant" && rec.isApiErrorMessage !== true && rec.message?.usage != null;
}
function foldSubagentRecords(fold, records) {
  let moved = false;
  for (const rec of records) {
    fold.records++;
    const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
    if (!Number.isNaN(ts)) {
      if (fold.startedAt === void 0 || ts < fold.startedAt) fold.startedAt = ts;
      if (fold.lastAt === void 0 || ts > fold.lastAt) fold.lastAt = ts;
    }
    const content = rec.message?.content;
    if (rec.type === "assistant" && Array.isArray(content)) {
      for (const block of content) {
        if (!block || typeof block !== "object") continue;
        const b = block;
        if (b.type === "tool_use") fold.toolCalls++;
        else if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
          fold.summary = cap2(b.text.replace(/\s+/g, " ").trim());
        }
      }
    }
    if (bearsContext(rec)) moved = true;
    applySpawnEvents(fold, spawnEventsOf(rec));
  }
  foldFacts(fold.where, records);
  for (const u of usageRecordsOf(records)) {
    const best = fold.usage.get(u.messageId);
    if (!best || u.usage.output_tokens > best.usage.output_tokens) fold.usage.set(u.messageId, u);
  }
  if (moved) fold.contextTokens = contextOccupancy(records);
}
function stateOf(spawn2, digest) {
  if (spawn2.failed) return "failed";
  if (spawn2.returnedAt !== void 0) return "returned";
  return digest && digest.records > 0 ? "running" : "queued";
}
function nodesOf(spawns, agent, parent, depth, facts, seen, deps = {}) {
  const out = [];
  for (let i = 0; i < spawns.length; i++) {
    const spawn2 = spawns[i];
    if (seen.has(spawn2.toolUseId)) continue;
    seen.add(spawn2.toolUseId);
    const found = facts.get(spawn2.toolUseId);
    const digest = found?.digest;
    const started = digest && digest.records > 0 ? digest.startedAt : void 0;
    const node = {
      toolUseId: spawn2.toolUseId,
      name: found?.meta?.name ?? spawn2.name ?? spawn2.description ?? found?.agentId ?? spawn2.agentId ?? spawn2.toolUseId,
      agent,
      parent,
      depth,
      spawnIndex: i,
      siblingGroup: spawn2.siblingGroup,
      state: stateOf(spawn2, digest),
      queuedAt: spawn2.queuedAt,
      children: nodesOf(digest?.spawns ?? [], agent, spawn2.toolUseId, depth + 1, facts, seen, deps)
    };
    const agentId = found?.agentId ?? spawn2.agentId;
    const agentType = found?.meta?.agentType ?? spawn2.agentType;
    const model = found?.meta?.model ?? spawn2.model;
    const description = spawn2.description ?? found?.meta?.description;
    if (agentId) node.agentId = agentId;
    if (agentType) node.agentType = agentType;
    if (model) node.model = model;
    if (description) node.description = description;
    const work = workOf({ dispatched: description || spawn2.name || found?.meta?.name });
    if (work) node.work = work;
    const where = whereOf(digest?.where, deps.sessionFolder ?? "", deps.repoOf ?? (() => void 0));
    if (where) node.where = where;
    if (started !== void 0) node.startedAt = started;
    if (spawn2.returnedAt !== void 0) {
      node.returnedAt = spawn2.returnedAt;
      node.durationMs = spawn2.returnedAt - (started ?? spawn2.queuedAt);
    }
    if (spawn2.returnedSummary) node.returnedSummary = spawn2.returnedSummary;
    if (digest && digest.records > 0) {
      node.tokens = digest.tokens;
      if (digest.costUsd !== void 0) node.costUsd = digest.costUsd;
      if (digest.tokenSplit) node.tokenSplit = digest.tokenSplit;
      node.toolCalls = digest.toolCalls;
      node.contextTokens = digest.contextTokens;
      if (!node.returnedSummary && digest.summary) node.returnedSummary = digest.summary;
    }
    out.push(node);
  }
  return out;
}
function buildSubagentTree(roots, facts, deps = {}) {
  const tree = {};
  for (const root of roots) {
    const nodes = nodesOf(root.spawns, root.agent, root.agent, 1, facts, /* @__PURE__ */ new Set(), deps);
    if (nodes.length > 0) tree[root.agent] = nodes;
  }
  return tree;
}

// src/server/plan.ts
import { readFileSync, statSync } from "node:fs";

// plugin/hooks/team.ts
var TASK_HEADING = /^### Task (\d+): (.+)$/;
var STEP = /^- \[[ x]\] \*\*Step/;
var FENCE = /^\s*(`{3,}|~{3,})/;
function fencedLines(lines) {
  let open = null;
  return lines.map((line) => {
    const fence = FENCE.exec(line)?.[1];
    if (open === null) {
      if (!fence) return false;
      open = fence;
      return true;
    }
    if (fence && fence[0] === open[0] && fence.length >= open.length && line.trim() === fence) open = null;
    return true;
  });
}
function parsePlan(text) {
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  const tasks = [];
  lines.forEach((line, i) => {
    if (fenced[i]) return;
    const heading = TASK_HEADING.exec(line);
    if (heading) tasks.push({ n: Number(heading[1]), title: heading[2].trim(), written: false });
    else if (tasks.length > 0 && STEP.test(line)) tasks[tasks.length - 1].written = true;
  });
  return tasks;
}
function sectionOf(text, n) {
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  const headingAt = (i) => fenced[i] ? null : TASK_HEADING.exec(lines[i]);
  const start = lines.findIndex((_, i) => headingAt(i)?.[1] === String(n));
  if (start === -1) return void 0;
  const next = lines.findIndex((_, i) => i > start && headingAt(i) !== null);
  return lines.slice(start, next === -1 ? lines.length : next).join("\n").trimEnd();
}

// src/server/plan.ts
var PLAN_PATH = /\/docs\/team8-ai\/plans\/[^/]+\.md$/;
function planWriteOf(rec) {
  const content = rec.message?.content;
  if (!Array.isArray(content)) return void 0;
  let found;
  for (const block of content) {
    if (block.type !== "tool_use" || block.name !== "Write" && block.name !== "Edit") continue;
    const file = block.input?.file_path;
    if (typeof file === "string" && PLAN_PATH.test(file)) found = file;
  }
  return found;
}
function planPathOf(events, lead) {
  let found;
  for (const ev of events) {
    if (ev.kind !== "transcript") continue;
    const payload = ev.payload;
    if (payload.agent !== lead) continue;
    for (const rec of payload.records) found = planWriteOf(rec) ?? found;
  }
  return found;
}
function textOf(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return void 0;
  }
}
function createPlanReader() {
  let last;
  return {
    read(events, lead) {
      const file = planPathOf(events, lead);
      if (!file) return last = void 0;
      let mtime;
      try {
        mtime = statSync(file).mtimeMs;
      } catch {
        return last = void 0;
      }
      if (last?.path === file && last.mtime === mtime) return last;
      const text = textOf(file);
      if (text === void 0) return last = void 0;
      return last = { path: file, mtime, tasks: parsePlan(text) };
    },
    task(n) {
      if (!last) return void 0;
      const text = textOf(last.path);
      return text === void 0 ? void 0 : sectionOf(text, n);
    }
  };
}

// src/server/store.ts
var KIND_RETENTION = {
  task: 5e3,
  mail: 2e3,
  hook: 2e3,
  substatus: 500,
  roster: 200,
  statusline: 200,
  // A resolution is a human action (approve/deny/dismiss a card), not a
  // background event, so 500 is many days of them even on a busy console —
  // and safe regardless: trim() always drops a resolution's matching
  // `needsyou` create alongside it, so nothing here is ever left dangling.
  "needsyou-resolved": 500,
  // One row per run per re-read, folded last-wins per runId, so this caps
  // re-reads and not runs. A LIVE run is re-appended on every journal append —
  // the only kind here whose row count grows with a run's length rather than
  // with how many there are — and 16 runs was the whole of a heavy week on the
  // capture machine. Rows are ~9 KB each with the script stripped (leanRun).
  workflow: 500,
  // One row per RUN per drain of any of its agent transcripts, folded last-wins
  // per runId. A live run re-appends as its agents write, so like `workflow`
  // this caps re-reads rather than runs. Rows are small by construction — the
  // per-agent totals plus a burn series capped at WORKFLOW_BURN_SAMPLES points,
  // never the turns behind them.
  "workflow-usage": 500,
  // One digest per subagent per drain, folded last-wins per toolUseId — so this
  // caps re-reads, not subagents. A LIVE subagent re-appends on every drain of
  // its transcript, and a fan-out runs several at once, which is why the cap is
  // higher than workflow's: a digest is a few hundred bytes, not nine kilobytes.
  subagent: 2e3
};
var TRANSCRIPT_RECORDS_PER_AGENT = 1e3;
var TRANSCRIPT_EVENTS_PER_AGENT = 1200;
var PRUNE_EVERY = 250;
var TEAM_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
function isTeamName(team) {
  return TEAM_NAME.test(team);
}
function logPathFor(dbPath, team) {
  const name = isTeamName(team) ? team : "unknown";
  return path2.join(path2.dirname(dbPath), "logs", `${name}.jsonl`);
}
function runsDirFor(dbPath) {
  return path2.join(path2.dirname(dbPath), "logs", "runs");
}
function scratchLogPath(dbPath, runId) {
  return path2.join(runsDirFor(dbPath), `${runId}.jsonl`);
}
var STALE_LOG_MS = 30 * 24 * 60 * 60 * 1e3;
function encode(event, team) {
  return `${JSON.stringify({ ...event, team })}
`;
}
function decode(line) {
  let raw;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw?.seq !== "number" || typeof raw.ts !== "number" || typeof raw.kind !== "string") {
    return null;
  }
  return {
    // A log written before the log was team-scoped has no `team`.
    team: typeof raw.team === "string" ? raw.team : "",
    event: {
      seq: raw.seq,
      ts: raw.ts,
      kind: raw.kind,
      agent: typeof raw.agent === "string" ? raw.agent : void 0,
      payload: raw.payload ?? null
    }
  };
}
function needsYouId(payload) {
  const id = payload && typeof payload === "object" ? payload.id : void 0;
  return typeof id === "string" ? id : void 0;
}
function toolUseIdOf(payload) {
  const id = payload && typeof payload === "object" ? payload.toolUseId : void 0;
  return typeof id === "string" ? id : void 0;
}
function recordCount(payload) {
  const recs = payload && typeof payload === "object" ? payload.records : void 0;
  return Array.isArray(recs) ? recs.length : 0;
}
function readsFromStart(payload) {
  return payload !== null && typeof payload === "object" && payload.fromStart === true;
}
function carriesTotals(payload) {
  return payload !== null && typeof payload === "object" && payload.totals != null;
}
function totalsOf(payload) {
  const totals = payload && typeof payload === "object" ? payload.totals : void 0;
  return totals != null && typeof totals === "object" ? totals : void 0;
}
function recordsOf(payload) {
  const recs = payload && typeof payload === "object" ? payload.records : void 0;
  return Array.isArray(recs) ? recs : [];
}
function usageFrom(rows) {
  const recs = [];
  for (const e of rows) for (const r of recordsOf(e.payload)) if (r != null) recs.push(r);
  const usage = dedupeUsage(usageRecordsOf(recs));
  const partial = isPartialTotal(usage);
  return { costUsd: totalCost(usage), tokens: tokensOf(usage), split: splitTok(usage), ...partial ? { partial: true } : {} };
}
function withTotals(e, totals) {
  return { ...e, payload: { ...e.payload, totals } };
}
function withRecords(e, records) {
  return { ...e, payload: { ...e.payload, records } };
}
function readableRows(events, agent) {
  const rows = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind !== "transcript" || (e.agent ?? "") !== agent) continue;
    rows.push(e);
    if (readsFromStart(e.payload)) break;
  }
  return rows.reverse();
}
function transcriptDrops(events) {
  const drop = /* @__PURE__ */ new Set();
  const trimmed = /* @__PURE__ */ new Map();
  const keptRecords = /* @__PURE__ */ new Map();
  const keptEvents = /* @__PURE__ */ new Map();
  const pastReset = /* @__PURE__ */ new Set();
  const newestKept = /* @__PURE__ */ new Map();
  const newestTotals = /* @__PURE__ */ new Map();
  const losing = /* @__PURE__ */ new Set();
  const dispatches = /* @__PURE__ */ new Set();
  for (const e of events) {
    if (e.kind !== "transcript") continue;
    for (const rec of recordsOf(e.payload)) for (const id of dispatchIdsOf(rec)) dispatches.add(id);
  }
  const isAnchor = (rec) => planWriteOf(rec) !== void 0 || dispatchIdsOf(rec).length > 0 || resultIdsOf(rec).some((id) => dispatches.has(id));
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind !== "transcript") continue;
    const agent = e.agent ?? "";
    if (!newestTotals.has(agent) && carriesTotals(e.payload)) newestTotals.set(agent, e);
    if (pastReset.has(agent)) {
      drop.add(e);
      losing.add(agent);
      continue;
    }
    if (readsFromStart(e.payload)) pastReset.add(agent);
    const records = keptRecords.get(agent) ?? 0;
    const count = keptEvents.get(agent) ?? 0;
    if (records >= TRANSCRIPT_RECORDS_PER_AGENT || count >= TRANSCRIPT_EVENTS_PER_AGENT) {
      const anchors = recordsOf(e.payload).filter(isAnchor);
      if (anchors.length > 0) trimmed.set(e, withRecords(e, anchors));
      else drop.add(e);
      losing.add(agent);
      continue;
    }
    const held = recordCount(e.payload);
    const room = TRANSCRIPT_RECORDS_PER_AGENT - records;
    if (held > room) {
      const all = recordsOf(e.payload);
      const cut = all.length - room;
      trimmed.set(e, withRecords(e, [...all.slice(0, cut).filter(isAnchor), ...all.slice(cut)]));
      keptRecords.set(agent, TRANSCRIPT_RECORDS_PER_AGENT);
      losing.add(agent);
    } else {
      keptRecords.set(agent, records + held);
    }
    keptEvents.set(agent, count + 1);
    if (!newestKept.has(agent) && e.payload !== null && typeof e.payload === "object") {
      newestKept.set(agent, e);
    }
  }
  for (const agent of losing) {
    const survivor = newestKept.get(agent);
    if (!survivor) continue;
    const winner = newestTotals.get(agent);
    if (winner && !drop.has(winner)) continue;
    const carried = winner && totalsOf(winner.payload) || usageFrom(readableRows(events, agent));
    trimmed.set(survivor, withTotals(trimmed.get(survivor) ?? survivor, carried));
  }
  return { drop, trimmed };
}
function trim(events) {
  const newestDigest = /* @__PURE__ */ new Map();
  for (const e of events) {
    if (e.kind !== "subagent") continue;
    const id = toolUseIdOf(e.payload);
    if (id) newestDigest.set(id, e);
  }
  const pinned = new Set(newestDigest.values());
  const counts = /* @__PURE__ */ new Map();
  for (const e of events) if (!pinned.has(e)) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const excess = /* @__PURE__ */ new Map();
  for (const [kind, keep] of Object.entries(KIND_RETENTION)) {
    const over = (counts.get(kind) ?? 0) - keep;
    if (over > 0) excess.set(kind, over);
  }
  const { drop: transcripts, trimmed } = transcriptDrops(events);
  if (excess.size === 0 && transcripts.size === 0 && trimmed.size === 0) return events;
  const closedIds = /* @__PURE__ */ new Set();
  let closedOver = excess.get("needsyou-resolved") ?? 0;
  for (const e of events) {
    if (closedOver <= 0) break;
    if (e.kind !== "needsyou-resolved") continue;
    const id = needsYouId(e.payload);
    if (id) closedIds.add(id);
    closedOver--;
  }
  const kept = events.filter((e) => {
    if (transcripts.has(e)) return false;
    if (pinned.has(e)) return true;
    if (e.kind === "needsyou") {
      const id = needsYouId(e.payload);
      if (id && closedIds.has(id)) return false;
    }
    const over = excess.get(e.kind);
    if (!over) return true;
    excess.set(e.kind, over - 1);
    return false;
  });
  return trimmed.size === 0 ? kept : kept.map((e) => trimmed.get(e) ?? e);
}
function gcStaleLogs(dir, keep) {
  const cutoff = Date.now() - STALE_LOG_MS;
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.endsWith(".jsonl") && !name.endsWith(".tmp")) continue;
    const candidate = path2.join(dir, name);
    if (candidate === keep) continue;
    try {
      if (statSync2(candidate).mtimeMs < cutoff) unlinkSync(candidate);
    } catch {
    }
  }
}
function sizeOf(file) {
  try {
    return statSync2(file).size;
  } catch {
    return 0;
  }
}
function rowKey(e) {
  return `${e.ts} ${e.kind} ${e.agent ?? ""} ${JSON.stringify(e.payload)}`;
}
function migrateLegacyLog(dbPath, runId) {
  let contents;
  try {
    contents = readFileSync2(dbPath, "utf8");
  } catch {
    return;
  }
  const byTeam = /* @__PURE__ */ new Map();
  for (const line of contents.split("\n")) {
    if (!line) continue;
    const record = decode(line);
    if (!record || !isTeamName(record.team)) continue;
    const rows = byTeam.get(record.team) ?? [];
    rows.push(record.event);
    byTeam.set(record.team, rows);
  }
  let recovered = 0;
  let touched = 0;
  let deferred = 0;
  for (const [team, legacy] of byTeam) {
    const file = logPathFor(dbPath, team);
    const before = sizeOf(file);
    const tmp = `${file}.${runId}.tmp`;
    try {
      const existing = [];
      if (before > 0) {
        for (const line of readFileSync2(file, "utf8").split("\n")) {
          if (!line) continue;
          const record = decode(line);
          if (record) existing.push(record.event);
        }
      }
      const have = new Set(existing.map(rowKey));
      const fresh2 = legacy.filter((e) => !have.has(rowKey(e)));
      if (fresh2.length === 0) continue;
      const out = [];
      let l = 0;
      let n = 0;
      while (l < fresh2.length || n < existing.length) {
        const takeLegacy = n >= existing.length || l < fresh2.length && fresh2[l].ts <= existing[n].ts;
        out.push(takeLegacy ? fresh2[l++] : existing[n++]);
      }
      writeFileSync(tmp, out.map((e, i) => encode({ ...e, seq: i + 1 }, team)).join(""));
      if (sizeOf(file) !== before) {
        unlinkSync(tmp);
        deferred++;
        continue;
      }
      renameSync(tmp, file);
      recovered += fresh2.length;
      touched++;
    } catch (err) {
      logError(`migrating ${team}`, err);
      deferred++;
    }
  }
  const base = path2.basename(dbPath);
  if (deferred > 0) {
    logInfo(
      `recovered ${recovered} row(s) from ${base} into ${touched} team log(s); ${deferred} team log(s) are open in another console, so ${base} is left in place and the next start retries`
    );
    return;
  }
  const aside = `${dbPath}.migrated-${Date.now()}`;
  try {
    renameSync(dbPath, aside);
  } catch (err) {
    if (err.code !== "ENOENT") logError(`renaming ${base} aside`, err);
    return;
  }
  logInfo(
    `recovered ${recovered} row(s) from ${base} into ${touched} team log(s); the original is at ${aside}`
  );
}
function ownerPathFor(file) {
  return `${file}.owner`;
}
function stampOwner(file) {
  const owner = ownerPathFor(file);
  try {
    const prev = JSON.parse(readFileSync2(owner, "utf8"));
    const pid = typeof prev.pid === "number" ? prev.pid : 0;
    if (pid && pid !== process.pid && isPidAlive(pid)) {
      logInfo(
        `${file} is already open in process ${pid} \u2014 two consoles on one team log double every ingested row, and each can only resolve its own permission cards`
      );
    }
  } catch {
  }
  try {
    writeFileSync(owner, `${JSON.stringify({ pid: process.pid, since: Date.now() })}
`);
  } catch (err) {
    logError(`stamping ${owner}`, err);
  }
}
function clearOwner(file) {
  const owner = ownerPathFor(file);
  try {
    const prev = JSON.parse(readFileSync2(owner, "utf8"));
    if (prev.pid !== process.pid) return;
    unlinkSync(owner);
  } catch {
  }
}
function openStore(dbPath, team = "") {
  const runId = `${process.pid}-${randomUUID().slice(0, 8)}`;
  let current = isTeamName(team) ? team : "";
  let file = current === "" ? scratchLogPath(dbPath, runId) : logPathFor(dbPath, current);
  const logsDir = path2.join(path2.dirname(dbPath), "logs");
  const runsDir = runsDirFor(dbPath);
  mkdirSync(runsDir, { recursive: true });
  migrateLegacyLog(dbPath, runId);
  gcStaleLogs(logsDir, file);
  gcStaleLogs(runsDir, file);
  if (current !== "") stampOwner(file);
  let sincePrune = 0;
  let nextSeq = 1;
  let events = [];
  let dirty = false;
  let accounted = 0;
  let warnedShared = false;
  const load = () => {
    events = [];
    nextSeq = 1;
    let buf;
    try {
      buf = readFileSync2(file);
    } catch {
      buf = Buffer.alloc(0);
    }
    accounted = buf.length;
    for (const line of buf.toString("utf8").split("\n")) {
      if (!line) continue;
      const record = decode(line);
      if (!record) {
        dirty = true;
        continue;
      }
      if (record.event.seq >= nextSeq) nextSeq = record.event.seq + 1;
      if (record.team === current) events.push(record.event);
    }
  };
  const rewrite = () => {
    const size = sizeOf(file);
    if (size !== accounted) {
      if (!warnedShared) {
        warnedShared = true;
        logInfo(
          `${file} holds ${size - accounted} bytes this run did not write \u2014 another console is writing the same team log, so this one will stop compacting it`
        );
      }
      return false;
    }
    const body = events.map((e) => encode(e, current)).join("");
    const tmp = `${file}.${runId}.tmp`;
    writeFileSync(tmp, body);
    renameSync(tmp, file);
    accounted = Buffer.byteLength(body);
    return true;
  };
  const discardScratch = (scratch) => {
    try {
      unlinkSync(scratch);
    } catch {
    }
  };
  load();
  const loaded = events;
  events = trim(events);
  if (dirty || events !== loaded) {
    if (rewrite()) dirty = false;
  }
  return {
    append(kind, payload, agent) {
      const ts = Date.now();
      const seq2 = nextSeq++;
      const event = { seq: seq2, ts, kind, agent, payload: payload ?? null };
      events.push(event);
      const encoded = encode(event, current);
      appendFileSync(file, encoded);
      accounted += Buffer.byteLength(encoded);
      if (++sincePrune >= PRUNE_EVERY) {
        sincePrune = 0;
        const before = events;
        events = trim(events);
        if (events !== before) rewrite();
      }
      return { seq: seq2, ts, kind, agent, payload };
    },
    // The array is a copy; the rows in it are not. project() memoises each
    // record's derived lines on the record object, so handing back copies here
    // would leave the console correct and silently 18x slower.
    replay() {
      return events.slice();
    },
    setTeam(next) {
      if (next === current || !isTeamName(next)) return;
      const wasScratch = current === "";
      const adopted = wasScratch ? events : [];
      const scratch = file;
      current = next;
      file = logPathFor(dbPath, current);
      stampOwner(file);
      load();
      for (const e of adopted) {
        const moved = { ...e, seq: nextSeq++ };
        events.push(moved);
        const encoded = encode(moved, current);
        appendFileSync(file, encoded);
        accounted += Buffer.byteLength(encoded);
      }
      const before = events;
      events = trim(events);
      if (dirty || events !== before) {
        if (rewrite()) dirty = false;
      }
      if (wasScratch) discardScratch(scratch);
      else clearOwner(scratch);
    },
    close() {
      if (current === "") discardScratch(file);
      else clearOwner(file);
    }
  };
}

// src/shared/roster.ts
var ROLE_MAX = 80;
function typeFromSidecar(meta) {
  if (!meta) return "";
  return meta.agentType && meta.agentType !== meta.name ? meta.agentType : "";
}
function roleOf(meta, prompt) {
  const described = meta?.description?.trim();
  if (described) return described;
  const flat = (prompt ?? "").replace(/\s+/g, " ").trim();
  return flat.length > ROLE_MAX ? `${flat.slice(0, ROLE_MAX)}\u2026` : flat;
}
function buildRoster(config, sidecars) {
  const byName = new Map(sidecars.map((s) => [s.meta.name, s]));
  const roster = [];
  const claimed = /* @__PURE__ */ new Set();
  for (const member of config?.members ?? []) {
    const sidecar = byName.get(member.name);
    roster.push({
      name: member.name,
      agentId: member.agentId,
      isLead: member.agentId === config?.leadAgentId,
      agentType: member.agentType ?? typeFromSidecar(sidecar?.meta),
      rawModel: member.model ?? sidecar?.meta.model,
      role: roleOf(sidecar?.meta, member.prompt),
      color: member.color ?? sidecar?.meta.color,
      joinedAt: member.joinedAt,
      transcriptPath: sidecar?.transcriptPath
    });
    claimed.add(member.name);
  }
  for (const sidecar of sidecars) {
    if (claimed.has(sidecar.meta.name)) continue;
    roster.push({
      name: sidecar.meta.name,
      agentId: `${sidecar.meta.name}@${sidecar.meta.teamName}`,
      isLead: false,
      agentType: typeFromSidecar(sidecar.meta),
      rawModel: sidecar.meta.model,
      role: roleOf(sidecar.meta, void 0),
      color: sidecar.meta.color,
      joinedAt: 0,
      transcriptPath: sidecar.transcriptPath
    });
  }
  return roster;
}

// src/shared/domain.ts
var DIFF_LINES_CAP = 300;
var DIFF_LINE_TEXT_CAP = 200;
var CONSOLE_SENDER = "console";
var WORKFLOW_BURN_SAMPLES = 60;

// src/shared/mailbox.ts
var PROTOCOL_TYPES = /* @__PURE__ */ new Set([
  "task_assignment",
  "task_completed",
  "idle_notification",
  "plan_approval_request",
  "plan_approval_response",
  "permission_request",
  "permission_response",
  "shutdown_request",
  "shutdown_approved",
  "shutdown_rejected",
  "mode_set_request",
  "teammate_terminated"
]);
var FRAME_RE = /<teammate-message\s+([^>]*?)>\r?\n?([\s\S]*?)\r?\n?<\/teammate-message>/g;
var ATTR_RE = /(\w+)="([^"]*)"/g;
function fnv1a32(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function synthMsgId(from, text, ts) {
  return `bk-${fnv1a32(`${from}\0${text}\0${ts}`)}`;
}
function detectProtocol(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return void 0;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return void 0;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return void 0;
  const data = parsed;
  const type = data.type;
  if (typeof type !== "string" || !PROTOCOL_TYPES.has(type)) return void 0;
  return { type, data };
}
function parseInboxEntry(e, to) {
  const parsedTs = Date.parse(e.timestamp);
  const ts = Number.isNaN(parsedTs) ? 0 : parsedTs;
  return {
    msgId: e.msg_id ?? synthMsgId(e.from, e.text, ts),
    from: e.from,
    to,
    text: e.text,
    summary: e.summary,
    ts,
    tsIsDelivery: false,
    read: e.read === true,
    color: e.color,
    protocol: detectProtocol(e.text)
  };
}
function parseTeammateFrames(text, deliveredAt, to) {
  const out = [];
  FRAME_RE.lastIndex = 0;
  let frame2;
  while ((frame2 = FRAME_RE.exec(text)) !== null) {
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    let attr;
    while ((attr = ATTR_RE.exec(frame2[1])) !== null) attrs[attr[1]] = attr[2];
    const from = attrs.teammate_id;
    if (!from) continue;
    const body = frame2[2];
    out.push({
      msgId: synthMsgId(from, body, deliveredAt),
      from,
      to,
      text: body,
      summary: attrs.summary,
      ts: deliveredAt,
      tsIsDelivery: true,
      // A frame in the recipient's own transcript is the message inside its
      // context window: it was drained at that turn boundary by definition.
      read: true,
      color: attrs.color,
      protocol: detectProtocol(body)
    });
  }
  return out;
}
function splitTeammateDelivery(text) {
  const parts = [];
  FRAME_RE.lastIndex = 0;
  let at = 0;
  let frame2;
  while ((frame2 = FRAME_RE.exec(text)) !== null) {
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    let attr;
    while ((attr = ATTR_RE.exec(frame2[1])) !== null) attrs[attr[1]] = attr[2];
    if (frame2.index > at) parts.push({ text: text.slice(at, frame2.index) });
    parts.push(attrs.teammate_id ? { from: attrs.teammate_id, text: frame2[2] } : { text: frame2[2] });
    at = frame2.index + frame2[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts.length > 0 ? parts : [{ text }];
}
function contentKey(m) {
  return `${m.from}\0${m.to}\0${m.text}`;
}
function mergeMail(existing, incoming) {
  const all = [...existing, ...incoming];
  const ordered = [...all.filter((m) => !m.tsIsDelivery), ...all.filter((m) => m.tsIsDelivery)];
  const canonicalId = /* @__PURE__ */ new Map();
  const kept = /* @__PURE__ */ new Map();
  for (const message of ordered) {
    const key2 = contentKey(message);
    const id = canonicalId.get(key2) ?? message.msgId;
    canonicalId.set(key2, id);
    const previous = kept.get(id);
    if (!previous) {
      kept.set(id, { ...message, msgId: id });
      continue;
    }
    const read2 = previous.read || message.read;
    if (previous.tsIsDelivery && !message.tsIsDelivery) kept.set(id, { ...message, msgId: id, read: read2 });
    else if (read2 !== previous.read) kept.set(id, { ...previous, read: read2 });
  }
  return [...kept.values()].sort((a, b) => a.ts - b.ts);
}

// src/shared/transcript.ts
var TRANSCRIPT_TEXT_CAP = 1e3;
var TOOL_INPUT_KEYS = [
  "command",
  "file_path",
  "path",
  "pattern",
  "query",
  "url",
  "prompt",
  "message",
  "subject",
  "description",
  "taskId"
];
var INDENT = /^[^\S\n]*/;
function tidy2(s) {
  return s.split("\n").map((line) => {
    const indent = INDENT.exec(line)[0];
    const body = line.slice(indent.length).replace(/[^\S\n]+/g, " ").trimEnd();
    return body ? indent + body : "";
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
var LEADING_CD = /^cd[^\S\n]+("[^"]*"|'[^']*'|\S+)[^\S\n]*(?:&&|;|\n)\s*/;
function capText(s) {
  if (s.length <= TRANSCRIPT_TEXT_CAP) return s;
  return `${s.slice(0, TRANSCRIPT_TEXT_CAP - 1).replace(/[\uD800-\uDBFF]$/, "")}\u2026`;
}
function parseLine(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed;
}
function describeTool(name, input) {
  if (!input || typeof input !== "object") return name;
  const fields = input;
  for (const key2 of TOOL_INPUT_KEYS) {
    const value = fields[key2];
    if (typeof value === "string" && value.trim()) {
      const shown = name === "Bash" ? value.replace(LEADING_CD, "") : value;
      return capText(`${name}(${tidy2(shown)})`);
    }
  }
  return name;
}
function lineDiff(oldText, newText) {
  const oldLines = oldText.split("\n");
  const newLines2 = newText.split("\n");
  const n = oldLines.length;
  const m = newLines2.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i2 = n - 1; i2 >= 0; i2--) {
    for (let j2 = m - 1; j2 >= 0; j2--) {
      dp[i2][j2] = oldLines[i2] === newLines2[j2] ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === newLines2[j]) {
      ops.push({ sign: " ", text: oldLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ sign: "-", text: oldLines[i] });
      i++;
    } else {
      ops.push({ sign: "+", text: newLines2[j] });
      j++;
    }
  }
  while (i < n) ops.push({ sign: "-", text: oldLines[i++] });
  while (j < m) ops.push({ sign: "+", text: newLines2[j++] });
  return ops;
}
var LCS_CELL_BUDGET = 5e5;
function diffOfToolUse(name, input, agent, ts) {
  if (!input || typeof input !== "object") return void 0;
  const fields = input;
  const filePath = fields.file_path;
  if (typeof filePath !== "string" || !filePath) return void 0;
  let ops;
  if (name === "Edit" && typeof fields.old_string === "string" && typeof fields.new_string === "string") {
    const oldText = fields.old_string;
    const newText = fields.new_string;
    ops = (oldText.split("\n").length + 1) * (newText.split("\n").length + 1) <= LCS_CELL_BUDGET ? lineDiff(oldText, newText) : [
      ...oldText.split("\n").map((text) => ({ sign: "-", text })),
      ...newText.split("\n").map((text) => ({ sign: "+", text }))
    ];
  } else if (name === "Write" && typeof fields.content === "string") {
    ops = fields.content.split("\n").map((text) => ({ sign: "+", text }));
  } else {
    return void 0;
  }
  const added = ops.filter((o) => o.sign === "+").length;
  const removed = ops.filter((o) => o.sign === "-").length;
  const lineCapped = ops.length > DIFF_LINES_CAP;
  const kept = lineCapped ? ops.slice(0, DIFF_LINES_CAP) : ops;
  let textCapped = false;
  let oldLine = 1;
  let newLine = 1;
  const lines = kept.map(({ sign, text }) => {
    const oldLineNo = sign === "+" ? null : oldLine;
    const newLineNo = sign === "-" ? null : newLine;
    if (sign !== "+") oldLine++;
    if (sign !== "-") newLine++;
    let shown = text;
    if (shown.length > DIFF_LINE_TEXT_CAP) {
      textCapped = true;
      shown = `${shown.slice(0, DIFF_LINE_TEXT_CAP - 1)}\u2026`;
    }
    return { sign, oldLineNo, newLineNo, text: shown };
  });
  const oldCount = lines.filter((l) => l.sign !== "+").length;
  const newCount = lines.filter((l) => l.sign !== "-").length;
  const hunk = { header: `@@ -1,${oldCount} +1,${newCount} @@`, lines };
  const diff = { path: filePath, added, removed, agent, ts, hunks: [hunk] };
  if (lineCapped || textCapped) diff.truncated = true;
  return diff;
}
function deliveryDrafts(content) {
  const drafts = [];
  for (const part of splitTeammateDelivery(content)) {
    const text = tidy2(part.text);
    if (!text) continue;
    const marker = markerForUserText(part.text);
    if (part.from === void 0) {
      drafts.push({ marker, text });
      continue;
    }
    drafts.push({ marker: marker === "\u276F" ? "\u2709" : marker, text, sender: part.from });
  }
  return drafts;
}
function isPromptTurn(rec) {
  if (rec.type !== "user") return false;
  const content = rec.message?.content;
  if (typeof content === "string") {
    return splitTeammateDelivery(content).some(
      (part) => part.from === void 0 && tidy2(part.text) !== "" && markerForUserText(part.text) === "\u276F"
    );
  }
  if (!Array.isArray(content)) return false;
  return content.some((block) => {
    if (!block || typeof block !== "object") return false;
    const b = block;
    return b.type === "text" && typeof b.text === "string" && tidy2(b.text) !== "";
  });
}
function markerForUserText(body) {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) {
    try {
      const frame2 = JSON.parse(trimmed);
      if (frame2.type === "idle_notification") return "\u25CB";
      if (typeof frame2.type === "string" && frame2.type.endsWith("_request")) return "\u25B2";
    } catch {
    }
  }
  return "\u276F";
}
function markerForResult(text, isError) {
  if (isError) return "\u2717";
  if (/\b\d+ insertions?\(\+\)|\b\d+ deletions?\(-\)/.test(text)) return "+";
  if (/^(error|warning|failed|found \d+)/i.test(text)) return "!";
  if (/^(updated|created|wrote|applied|added|completed|done|success)/i.test(text)) return "\u2713";
  return "\u23BF";
}
var DECLINE_MESSAGE = "User declined to answer";
function answeredQuestions(result) {
  if (!result || typeof result !== "object") return void 0;
  const { questions, answers } = result;
  if (!Array.isArray(questions) || !answers || typeof answers !== "object") return void 0;
  return questions.map((q) => {
    const { question, header } = q ?? {};
    const answer = typeof question === "string" ? answers[question] : void 0;
    return { header: typeof header === "string" ? header : "", answer: typeof answer === "string" ? answer : "" };
  });
}
function resultText(content) {
  if (typeof content === "string") return tidy2(content);
  if (Array.isArray(content)) {
    return tidy2(
      content.map((block) => {
        if (block && typeof block === "object") {
          const text = block.text;
          if (typeof text === "string") return text;
        }
        return JSON.stringify(block);
      }).join(" ")
    );
  }
  return tidy2(JSON.stringify(content ?? ""));
}
function draftsOf(rec, agent = "") {
  if (!rec.uuid || !rec.timestamp) return null;
  const ts = Date.parse(rec.timestamp);
  if (Number.isNaN(ts)) return null;
  const drafts = [];
  const content = rec.message?.content;
  if (rec.type === "user") {
    if (typeof content === "string") {
      for (const draft of deliveryDrafts(content)) drafts.push(draft);
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (!block || typeof block !== "object") continue;
        const b = block;
        if (b.type === "tool_result") {
          const answers = answeredQuestions(rec.toolUseResult);
          const text = resultText(b.content);
          if (answers) drafts.push({ marker: "\u23BF", text: "User answered Claude's questions:", answers });
          else if (text === DECLINE_MESSAGE) drafts.push({ marker: "\u23BF", text: "User declined to answer \xB7 wants to chat" });
          else if (text) drafts.push({ marker: markerForResult(text, b.is_error === true), text });
        } else if (b.type === "text" && typeof b.text === "string") {
          const text = tidy2(b.text);
          if (text) drafts.push({ marker: "\u276F", text });
        }
      }
    }
  } else if (rec.type === "assistant" && Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      const b = block;
      if (b.type === "text" && typeof b.text === "string") {
        const text = tidy2(b.text);
        if (text) drafts.push({ marker: "\u23FA", text });
      } else if (b.type === "tool_use" && typeof b.name === "string") {
        const diff = diffOfToolUse(b.name, b.input, agent, ts);
        const draft = { marker: "\u23FA", text: describeTool(b.name, b.input) };
        if (diff) draft.diff = diff;
        drafts.push(draft);
      }
    }
  }
  return { ts, drafts };
}
function toTranscriptLines(rec, agent = "") {
  const built = draftsOf(rec, agent);
  if (!built) return [];
  return built.drafts.map((draft, i) => ({
    id: `${rec.uuid}#${i}`,
    marker: draft.marker,
    text: capText(draft.text),
    ts: built.ts,
    ...draft.diff ? { diff: draft.diff } : {},
    ...draft.sender ? { sender: draft.sender } : {},
    ...draft.answers ? { answers: draft.answers } : {}
  }));
}
function toolErrorsOf(rec) {
  const content = rec.message?.content;
  if (rec.type !== "user" || !Array.isArray(content)) return [];
  const out = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block;
    if (b.type !== "tool_result" || b.is_error !== true) continue;
    const text = resultText(b.content);
    if (text && text !== DECLINE_MESSAGE) out.push(capText(text.replace(/\s+/g, " ").trim()));
  }
  return out;
}
function fullLineText(rec, index) {
  return draftsOf(rec)?.drafts[index]?.text;
}
function currentToolOf(rec) {
  const content = rec.message?.content;
  if (rec.type !== "assistant" || !Array.isArray(content)) return void 0;
  let found;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block;
    if (b.type === "tool_use" && typeof b.name === "string") found = describeTool(b.name, b.input);
  }
  return found;
}

// src/shared/status.ts
var AGENT_STALE_MS = 30 * 60 * 1e3;
var LOG_CLOCK_SKEW_MS = 5 * 60 * 1e3;
function isWallClockLog(mtimeMs, lastRecordTs) {
  if (mtimeMs === void 0 || lastRecordTs <= 0) return false;
  return Math.abs(mtimeMs - lastRecordTs) <= LOG_CLOCK_SKEW_MS;
}
function deriveTaskState(raw, task, agents) {
  if (raw === "completed") return "completed";
  const owner = task.owner ? agents.find((a) => a.name === task.owner) : void 0;
  if (owner?.status === "plan_pending") return "plan_pending";
  if (owner?.status === "failed") return "failed";
  if (owner?.status === "blocked") return "blocked";
  if (raw === "pending" && task.blockedBy.length > 0) return "blocked";
  return raw;
}

// src/server/project.ts
var PROJECTED_TRANSCRIPT_LINES = 60;
var MARK_TEXT_CAP = 120;
function lastAssistantModel(records) {
  for (let i = records.length - 1; i >= 0; i--) {
    const m = records[i].message?.model;
    if (records[i].type === "assistant" && m) return m;
  }
  return void 0;
}
function memoisable(rec) {
  return rec !== null && typeof rec === "object";
}
var lineMemo = /* @__PURE__ */ new WeakMap();
function timelineOf(changes) {
  changes.sort((a, b) => a.ts - b.ts);
  const out = [];
  for (const c of changes) if (c.phase !== out[out.length - 1]?.phase) out.push(c);
  return out;
}
function waitingLine(card, ts) {
  const n = card.questions?.length ?? 0;
  return { id: `${card.id}#waiting`, marker: "\u23BF", text: `waiting on you \xB7 ${n} question${n === 1 ? "" : "s"}`, ts };
}
function linesOf(rec, agent) {
  if (!memoisable(rec)) return toTranscriptLines(rec, agent);
  const byAgent = lineMemo.get(rec) ?? /* @__PURE__ */ new Map();
  let lines = byAgent.get(agent);
  if (!lines) {
    lines = toTranscriptLines(rec, agent);
    byAgent.set(agent, lines);
    lineMemo.set(rec, byAgent);
  }
  return lines;
}
var NO_TOOL = /* @__PURE__ */ Symbol("no tool");
var toolMemo = /* @__PURE__ */ new WeakMap();
function toolOf(rec) {
  if (!memoisable(rec)) return currentToolOf(rec);
  const hit = toolMemo.get(rec);
  if (hit !== void 0) return hit === NO_TOOL ? void 0 : hit;
  const tool = currentToolOf(rec);
  toolMemo.set(rec, tool ?? NO_TOOL);
  return tool;
}
var spawnMemo = /* @__PURE__ */ new WeakMap();
function spawnEventsFor(rec) {
  if (!memoisable(rec)) return spawnEventsOf(rec);
  let events = spawnMemo.get(rec);
  if (events === void 0) {
    events = spawnEventsOf(rec);
    spawnMemo.set(rec, events);
  }
  return events;
}
var AFTER_STOP = /* @__PURE__ */ new Set(["stop_hook_summary", "turn_duration", "away_summary"]);
var isAfterStop = (rec) => rec.type === "system" && AFTER_STOP.has(rec.subtype ?? "") || rec.attachment?.type === "hook_success";
function transcriptHistory(events, agent) {
  const records = [];
  const seen = /* @__PURE__ */ new Set();
  for (const ev of events) {
    if (ev.kind !== "transcript") continue;
    const p = ev.payload;
    if (p.agent !== agent) continue;
    if (p.fromStart) {
      records.length = 0;
      seen.clear();
    }
    for (const rec of p.records) {
      const key2 = rec.uuid ?? "";
      if (key2 && seen.has(key2)) continue;
      if (key2) seen.add(key2);
      records.push(rec);
    }
  }
  const lines = [];
  for (const rec of records) lines.push(...linesOf(rec, agent));
  return lines;
}
function transcriptLineText(events, agent, id) {
  const hash = id.lastIndexOf("#");
  if (hash <= 0) return void 0;
  const uuid = id.slice(0, hash);
  const suffix = id.slice(hash + 1);
  if (!/^\d+$/.test(suffix)) return void 0;
  const index = Number(suffix);
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.kind !== "transcript") continue;
    const p = ev.payload;
    if (p.agent !== agent) continue;
    for (const rec of p.records) {
      if (rec.uuid !== uuid) continue;
      return fullLineText(rec, index);
    }
  }
  return void 0;
}
function project(events, readOnly, now = Date.now(), deps = {}) {
  let config = null;
  let sidecars = [];
  let branch;
  let sessionName;
  let rateLimits;
  const records = /* @__PURE__ */ new Map();
  const seenRecords = /* @__PURE__ */ new Map();
  const tasksRaw = /* @__PURE__ */ new Map();
  const completedAt = /* @__PURE__ */ new Map();
  const unread = /* @__PURE__ */ new Map();
  const substatus = /* @__PURE__ */ new Map();
  const currentTool = /* @__PURE__ */ new Map();
  const whereFacts = /* @__PURE__ */ new Map();
  const errors = /* @__PURE__ */ new Map();
  const lastActivity = /* @__PURE__ */ new Map();
  const logClock = /* @__PURE__ */ new Map();
  const needsYou = /* @__PURE__ */ new Map();
  const cardAt = /* @__PURE__ */ new Map();
  const usageTotals = /* @__PURE__ */ new Map();
  const spawnFolds = /* @__PURE__ */ new Map();
  const subagentFacts = /* @__PURE__ */ new Map();
  let mail = [];
  const phases = /* @__PURE__ */ new Map();
  const phase = (agent, ts, p) => {
    const list = phases.get(agent) ?? [];
    list.push({ ts, phase: p });
    phases.set(agent, list);
  };
  const bump = (agent, ts) => {
    if (ts > (lastActivity.get(agent) ?? -1)) lastActivity.set(agent, ts);
    phase(agent, ts, "working");
  };
  const marks = /* @__PURE__ */ new Map();
  const mark = (agent, ts, kind, text) => {
    const list = marks.get(agent) ?? [];
    list.push({ ts, kind, text: text.slice(0, MARK_TEXT_CAP) });
    marks.set(agent, list);
  };
  const lastIdle = /* @__PURE__ */ new Map();
  const idleAt = (agent, ts) => {
    if (ts > (lastIdle.get(agent) ?? -1)) lastIdle.set(agent, ts);
    phase(agent, ts, "idle");
  };
  for (const ev of events) {
    switch (ev.kind) {
      case "roster": {
        const p = ev.payload;
        if (p.config) config = p.config;
        if (p.sidecars && p.sidecars.length > 0) sidecars = p.sidecars;
        break;
      }
      case "transcript": {
        const p = ev.payload;
        if (p.totals) usageTotals.set(p.agent, p.totals);
        if (p.mtimeMs !== void 0) logClock.set(p.agent, p.mtimeMs);
        if (p.fromStart) {
          records.set(p.agent, []);
          seenRecords.set(p.agent, /* @__PURE__ */ new Set());
          spawnFolds.set(p.agent, emptySubagentFold());
          whereFacts.set(p.agent, emptyFacts());
        }
        const list = records.get(p.agent) ?? [];
        const seen = seenRecords.get(p.agent) ?? /* @__PURE__ */ new Set();
        const spawns = spawnFolds.get(p.agent) ?? emptySubagentFold();
        const facts = whereFacts.get(p.agent) ?? emptyFacts();
        for (const rec of p.records) {
          const key2 = rec.uuid ?? "";
          if (key2 && seen.has(key2)) continue;
          if (key2) seen.add(key2);
          list.push(rec);
          foldFacts(facts, [rec]);
          const tool = toolOf(rec);
          if (tool) currentTool.set(p.agent, tool);
          else if (rec.type === "user" && rec.toolUseResult !== void 0) {
            currentTool.set(p.agent, void 0);
          }
          if (rec.type === "assistant") {
            if (rec.isApiErrorMessage) {
              errors.set(p.agent, linesOf(rec, p.agent)[0]?.text ?? "api error");
            } else {
              errors.delete(p.agent);
            }
          }
          applySpawnEvents(spawns, spawnEventsFor(rec));
          const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
          if (!Number.isNaN(ts) && !isAfterStop(rec)) bump(p.agent, ts);
          if (!Number.isNaN(ts)) for (const text of toolErrorsOf(rec)) mark(p.agent, ts, "tool_error", text);
        }
        records.set(p.agent, list);
        seenRecords.set(p.agent, seen);
        spawnFolds.set(p.agent, spawns);
        whereFacts.set(p.agent, facts);
        break;
      }
      case "subagent": {
        const p = ev.payload;
        const held = subagentFacts.get(p.toolUseId)?.digest;
        if (p.digest.records === 0 && held && held.records > 0) break;
        subagentFacts.set(p.toolUseId, {
          agentId: p.agentId,
          meta: p.meta,
          digest: p.digest
        });
        break;
      }
      case "task": {
        const p = ev.payload;
        const prev = tasksRaw.get(p.id);
        if (prev) {
          const label = `${p.id} \xB7 ${p.subject}`;
          if (p.status === "in_progress" && prev.status !== "in_progress" && p.owner) mark(p.owner, ev.ts, "claimed", label);
          const closer = p.owner ?? prev.owner;
          if (p.status === "completed" && prev.status !== "completed" && closer) mark(closer, ev.ts, "closed", label);
        }
        if (p.status !== "completed") completedAt.delete(p.id);
        else if (prev?.status !== "completed" || !completedAt.has(p.id)) completedAt.set(p.id, ev.seq);
        tasksRaw.set(p.id, p);
        break;
      }
      case "task-removed": {
        tasksRaw.delete(ev.payload.id);
        completedAt.delete(ev.payload.id);
        break;
      }
      case "mail": {
        const p = ev.payload;
        if (p.source === "inbox") {
          mail = mergeMail(mail, p.entries.map((e) => parseInboxEntry(e, p.to)));
          unread.set(p.to, p.entries.filter((e) => e.read === false).length);
        } else {
          mail = mergeMail(mail, parseTeammateFrames(p.text, p.deliveredAt, p.to));
        }
        break;
      }
      case "hook": {
        const p = ev.payload;
        if (p.event === "PreToolUse" && p.toolName) currentTool.set(p.agent, p.toolName);
        if (p.event === "PostToolUse") currentTool.set(p.agent, void 0);
        if (p.error) errors.set(p.agent, p.error);
        if (p.event === "Stop") idleAt(p.agent, ev.ts);
        else if (p.event !== "Notification" && p.event !== "SessionEnd") bump(p.agent, ev.ts);
        break;
      }
      case "statusline": {
        const p = ev.payload;
        if (p.branch) branch = p.branch;
        if (p.sessionName) sessionName = p.sessionName;
        if (p.fiveHourPct !== void 0 || p.sevenDayPct !== void 0) {
          rateLimits = {
            fiveHourPct: p.fiveHourPct ?? 0,
            sevenDayPct: p.sevenDayPct ?? 0,
            resetsAt: p.resetsAt
          };
        }
        break;
      }
      case "substatus": {
        const p = ev.payload;
        substatus.set(p.agent, { ...substatus.get(p.agent), ...p });
        break;
      }
      case "needsyou": {
        const item = ev.payload;
        needsYou.set(item.id, item);
        cardAt.set(item.id, ev.ts);
        phase(item.agent, ev.ts, "waiting");
        break;
      }
      case "needsyou-resolved": {
        needsYou.delete(ev.payload.id);
        break;
      }
    }
  }
  for (const m of mail) if (m.protocol?.type === "idle_notification") idleAt(m.from, m.ts);
  let latestActivity = -1;
  for (const ts of lastActivity.values()) if (ts > latestActivity) latestActivity = ts;
  const cards = [...needsYou.values()].filter(
    (c) => c.expiresAt === void 0 || c.expiresAt > Date.now()
  );
  let totalTokens = 0;
  let costPartial = false;
  const liveMembers = config ? new Set(config.members.map((m) => m.name)) : null;
  const firstRecordAt = (recs) => {
    for (const rec of recs ?? []) {
      const at = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
      if (Number.isFinite(at)) return at;
    }
    return void 0;
  };
  const roster = buildRoster(config, sidecars);
  const soloLead = roster.length === 0 ? [...records.keys()][0] : void 0;
  if (soloLead !== void 0) {
    roster.push({
      name: soloLead,
      agentId: soloLead,
      isLead: true,
      agentType: "",
      role: "",
      // Its own first record, not 0: there is no config.json to carry a
      // createdAt here, and an epoch joinedAt rendered as `496798h 13m` in
      // both the column header and the bar.
      joinedAt: firstRecordAt(records.get(soloLead)) ?? 0
    });
  }
  const agents = roster.map((id) => {
    const recs = records.get(id.name) ?? [];
    const sub = substatus.get(id.name);
    const resolved = resolveModel(lastAssistantModel(recs) ?? sub?.model ?? id.rawModel);
    const carried = usageTotals.get(id.name);
    const usage = carried ? [] : dedupeUsage(usageRecordsOf(recs));
    totalTokens += carried ? carried.tokens : tokensOf(usage);
    if (carried ? carried.partial : isPartialTotal(usage)) costPartial = true;
    const tail = [];
    let have = 0;
    for (let i = recs.length - 1; i >= 0 && have < PROJECTED_TRANSCRIPT_LINES; i--) {
      const some = linesOf(recs[i], id.name);
      if (some.length === 0) continue;
      tail.push(some);
      have += some.length;
    }
    const lines = [];
    for (let i = tail.length - 1; i >= 0; i--) for (const line of tail[i]) lines.push(line);
    const asking = cards.find((c) => c.agent === id.name && (c.questions?.length ?? 0) > 0);
    let status = "working";
    if (id.name !== soloLead && (!liveMembers || !liveMembers.has(id.name))) status = "departed";
    else if (errors.has(id.name)) status = "failed";
    else if (cards.some((c) => c.agent === id.name && c.kind === "plan")) status = "plan_pending";
    else if (asking) status = "asking";
    else {
      const act = lastActivity.get(id.name) ?? -1;
      const idle = lastIdle.get(id.name) ?? -1;
      if (act < 0 || idle >= act) status = "idle";
      else if (latestActivity - act > AGENT_STALE_MS) status = "departed";
      else if (isWallClockLog(logClock.get(id.name), act) && now - act > AGENT_STALE_MS) {
        status = "idle";
      }
    }
    const owned = [...tasksRaw.values()].filter((t) => t.owner === id.name);
    const doing = owned.find((t) => t.status === "in_progress");
    const finished = status === "departed" ? owned.filter((t) => t.status === "completed").sort((a, b) => (completedAt.get(b.id) ?? -1) - (completedAt.get(a.id) ?? -1))[0] : void 0;
    const task = doing ? doing.activeForm || doing.subject : finished?.subject;
    const lastPrompt = () => {
      const fromLines = [...lines].reverse().find((l) => l.marker === "\u276F");
      if (fromLines) return fromLines.text;
      for (let i = recs.length - 1; i >= 0; i--) {
        if (isPromptTurn(recs[i])) return linesOf(recs[i], id.name).find((l) => l.marker === "\u276F")?.text;
      }
      return void 0;
    };
    const work = workOf({
      task,
      dispatched: id.role,
      // workOf takes the first source with text — task, then dispatched, then
      // prompt — so the prompt is only worth finding when the two before it are blank.
      prompt: (task ?? "").trim() || id.role.trim() ? void 0 : lastPrompt(),
      tool: status === "departed" ? void 0 : currentTool.get(id.name)
    });
    const where = whereOf(whereFacts.get(id.name), deps.sessionFolder ?? "", deps.repoOf ?? (() => void 0));
    return {
      name: id.name,
      agentId: id.agentId,
      isLead: id.isLead,
      agentType: id.agentType,
      model: resolved.canonical,
      role: id.role,
      color: id.color,
      status,
      currentTool: currentTool.get(id.name),
      ...work ? { work } : {},
      ...where ? { where } : {},
      turns: recs.reduce((n, rec) => n + (isPromptTurn(rec) ? 1 : 0), 0),
      turnStartedAt: recs.reduce((at, rec) => {
        if (!isPromptTurn(rec)) return at;
        const t = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
        return Number.isFinite(t) ? t : at;
      }, void 0),
      contextTokens: sub?.tokenCount ?? contextOccupancy(recs),
      contextLimit: resolved.window,
      compactAt: resolved.compactAt,
      costUsd: carried ? carried.costUsd : totalCost(usage),
      tokenSplit: carried ? carried.split : splitTok(usage),
      startedAt: id.joinedAt,
      timeline: timelineOf(phases.get(id.name) ?? []),
      marks: (marks.get(id.name) ?? []).sort((a, b) => a.ts - b.ts),
      transcript: asking ? [...lines.slice(-PROJECTED_TRANSCRIPT_LINES), waitingLine(asking, cardAt.get(asking.id) ?? 0)] : lines.slice(-PROJECTED_TRANSCRIPT_LINES),
      unread: unread.get(id.name) ?? 0,
      error: errors.get(id.name)
    };
  });
  const tasks = [...tasksRaw.values()].map((t) => {
    const blockedBy = t.blockedBy ?? [];
    const openBlockedBy = blockedBy.filter((id) => tasksRaw.get(id)?.status !== "completed");
    return {
      id: t.id,
      subject: t.subject,
      description: t.description,
      activeForm: t.activeForm,
      owner: t.owner,
      state: deriveTaskState(t.status, { owner: t.owner, blockedBy: openBlockedBy }, agents),
      blocks: t.blocks ?? [],
      blockedBy,
      openBlockedBy,
      metadata: t.metadata
    };
  });
  for (const agent of agents) {
    if (agent.status !== "working") continue;
    const owned = tasks.filter((t) => t.owner === agent.name);
    if (owned.some((t) => t.state === "in_progress")) continue;
    if (owned.some((t) => t.state === "blocked")) agent.status = "blocked";
  }
  const subagents = buildSubagentTree(
    agents.map((a) => ({ agent: a.name, spawns: spawnFolds.get(a.name)?.spawns ?? [] })),
    subagentFacts,
    deps
  );
  let taskCallTokens = 0;
  let taskCallCostUsd = 0;
  for (const { digest } of subagentFacts.values()) {
    if (!digest || digest.costUsd === void 0) continue;
    taskCallTokens += digest.tokens;
    taskCallCostUsd += digest.costUsd;
  }
  const leadMember = config?.members.find((m) => m.agentId === config.leadAgentId) ?? config?.members[0];
  return {
    teamName: config?.name ?? "",
    sessionName,
    leadSessionId: config?.leadSessionId ?? "",
    branch,
    folder: leadMember?.cwd,
    // A config-less session has no createdAt, so the lead's own start stands in
    // — the alternative is an elapsed measured from the epoch.
    startedAt: config?.createdAt ?? agents.find((a) => a.isLead)?.startedAt ?? 0,
    totalTokens: totalTokens + taskCallTokens,
    totalCostUsd: agents.reduce((sum, a) => sum + a.costUsd, 0) + taskCallCostUsd,
    ...costPartial ? { costPartial: true } : {},
    rateLimits,
    agents,
    tasks,
    mail,
    needsYou: cards,
    readOnly,
    ...Object.keys(subagents).length > 0 ? { subagents } : {}
  };
}

// src/server/control/permits.ts
import { randomUUID as randomUUID2 } from "node:crypto";
var AUTO_DENY_FACTOR = 0.9;
function holdMsFor(timeoutMs) {
  return Math.floor(timeoutMs * AUTO_DENY_FACTOR);
}
function autoDenyReason(timeoutMs) {
  return `auto-denied after ${holdMsFor(timeoutMs)}ms with no operator response`;
}
function createPermits() {
  const held = /* @__PURE__ */ new Map();
  const take = (id) => {
    const entry = held.get(id);
    if (!entry) return void 0;
    clearTimeout(entry.timer);
    held.delete(id);
    return entry;
  };
  return {
    hold(agent, toolName, input, timeoutMs, foreign) {
      const id = randomUUID2();
      const holdMs = holdMsFor(timeoutMs);
      let settle;
      const promise = new Promise((res) => {
        settle = res;
      });
      const timer = setTimeout(() => {
        held.delete(id);
        settle(foreign ? { decision: "withdrawn" } : { decision: "deny", reason: autoDenyReason(timeoutMs) });
      }, holdMs);
      timer.unref?.();
      held.set(id, {
        permit: {
          id,
          agent,
          toolName,
          input,
          expiresAt: Date.now() + holdMs,
          ...foreign ? { session: foreign.session, card: { id, ...foreign.card } } : {}
        },
        timer,
        settle
      });
      return { id, promise };
    },
    resolve(id, decision, reason, updatedInput) {
      const entry = take(id);
      if (!entry) return false;
      entry.settle({ decision, reason, updatedInput });
      return true;
    },
    withdraw(id) {
      const entry = take(id);
      if (!entry) return false;
      entry.settle({ decision: "withdrawn" });
      return true;
    },
    list() {
      return [...held.values()].map((e) => e.permit);
    }
  };
}

// src/server/ingest/hooks.ts
var DEFAULT_PERMISSION_TIMEOUT_MS = 6e5;
var PROGRESS_STALL_MS = 12e4;
function stalledTask(events, agent, now) {
  const tasks = /* @__PURE__ */ new Map();
  for (const ev of events) {
    if (ev.kind === "task-removed") tasks.delete(ev.payload.id);
    if (ev.kind !== "task") continue;
    const task = ev.payload;
    const prev = tasks.get(task.id);
    const moved = !prev || prev.task.status !== task.status || prev.task.metadata?.progress !== task.metadata?.progress;
    tasks.set(task.id, { task, since: moved ? ev.ts : prev.since });
  }
  for (const { task, since } of tasks.values()) {
    if (task.owner === agent && task.status === "in_progress" && now - since >= PROGRESS_STALL_MS) return task;
  }
  return void 0;
}
function createHookHandlers(deps) {
  const { store, permits } = deps;
  const leadName = deps.leadName ?? "team-lead";
  const remindedAt = /* @__PURE__ */ new Map();
  const ownsHold = (p, agent, sid) => p.agent === agent && (p.session === void 0 || p.session === sid);
  const touched = (agent) => {
    try {
      deps.onAgentActivity?.(agent);
    } catch (err) {
      logError("drain on hook", err);
    }
  };
  const NOTHING = { status: 200, body: {} };
  const questionsOf = (event) => {
    const input = event.input;
    const list = event.tool === "AskUserQuestion" && input !== null && typeof input === "object" ? input.questions : void 0;
    return Array.isArray(list) ? list : void 0;
  };
  const holdPermission = async (translator, event, signal, session) => {
    if (deps.readOnly) return NOTHING;
    const timeoutMs = event.timeoutMs ?? deps.permissionTimeoutMs ?? DEFAULT_PERMISSION_TIMEOUT_MS;
    const questions = questionsOf(event);
    const context = questions && event.transcript ? await translator.askContext?.(event.transcript) : void 0;
    const card = {
      kind: "permission",
      agent: event.agent,
      reason: "permission",
      detail: questions ? `AskUserQuestion \u2014 ${questions.length} question(s) for you` : `${event.tool ?? "unknown"} \u2014 awaiting your decision`,
      expiresAt: Date.now() + holdMsFor(timeoutMs),
      ...questions ? { questions } : {},
      ...context ? { context } : {}
    };
    const held = permits.hold(event.agent, event.tool ?? "unknown", event.input, timeoutMs, session ? { session, card } : void 0);
    if (session) deps.publish?.();
    else store.append("needsyou", { id: held.id, ...card }, event.agent);
    const onGone = () => permits.withdraw(held.id);
    signal?.addEventListener("abort", onGone, { once: true });
    if (signal?.aborted) onGone();
    const decided = await held.promise;
    signal?.removeEventListener("abort", onGone);
    if (session) deps.publish?.();
    else store.append("needsyou-resolved", { id: held.id }, event.agent);
    return { status: 200, body: translator.answer(event, { kind: "permission", outcome: decided }) };
  };
  return {
    async hook(body, signal, harness) {
      try {
        const translator = deps.translatorFor(harness);
        const event = translator?.translate("hook", body, leadName);
        if (!translator || !event || event.route !== "hook") return NOTHING;
        const { agent, tool, session: sid } = event;
        const lead = deps.leadSessionId?.();
        const foreign = !event.scoped && !!lead && !!sid && sid !== lead;
        if (tool === "TaskList" && !event.scoped) return NOTHING;
        if (foreign && event.kind === "permission") return holdPermission(translator, event, signal, sid);
        if (foreign && event.kind !== "session-end") return NOTHING;
        store.append("hook", { event: event.name, agent, toolName: tool, text: event.text }, agent);
        if (event.kind === "session-end" && sid) deps.onSessionEnd?.(sid);
        touched(agent);
        if (event.kind === "tool-done") {
          for (const permit of permits.list()) {
            if (ownsHold(permit, agent, sid) && permit.toolName === tool) permits.resolve(permit.id, "allow");
          }
          const now = Date.now();
          const stalled = event.scoped && !deps.readOnly && now - (remindedAt.get(agent) ?? -Infinity) >= PROGRESS_STALL_MS ? stalledTask(store.replay(), agent, now) : void 0;
          if (stalled) {
            remindedAt.set(agent, now);
            const progress = stalled.metadata?.progress ?? 0;
            return {
              status: 200,
              body: translator.answer(event, {
                kind: "reminder",
                text: `team8-ai: Task ${stalled.id} has been at ${progress}% for over two minutes. If a step of your plan has landed since, TaskUpdate its metadata.progress to round(100 \xD7 steps done \xF7 steps); otherwise carry on.`
              })
            };
          }
        }
        const sessionOver = event.kind === "session-end" && (event.scoped || !lead || sid === lead);
        if (event.kind === "prompt" || sessionOver) {
          for (const permit of permits.list()) if (ownsHold(permit, agent, sid)) permits.withdraw(permit.id);
        }
        if (event.kind !== "permission") return NOTHING;
        return holdPermission(translator, event, signal);
      } catch (err) {
        logError("hook", err);
        return NOTHING;
      }
    },
    async statusline(body, harness) {
      try {
        const event = deps.translatorFor(harness)?.translate("statusline", body, leadName);
        if (event?.route === "statusline") {
          const { route: _route, agent, ...fields } = event;
          store.append("statusline", fields, agent);
          touched(agent);
        }
      } catch (err) {
        logError("statusline hook", err);
      }
      return NOTHING;
    },
    async substatus(body, harness) {
      try {
        const event = deps.translatorFor(harness)?.translate("substatus", body, leadName);
        if (event?.route === "substatus") {
          for (const row of event.rows) {
            store.append("substatus", row, row.agent);
            touched(row.agent);
          }
        }
      } catch (err) {
        logError("substatus hook", err);
      }
      return NOTHING;
    }
  };
}

// src/server/control/outbox.ts
import { randomUUID as randomUUID3 } from "node:crypto";
var HEARTBEAT_MS = 15e3;
var DROP_AFTER_MS = 6e4;
function createOutbox() {
  const queued = /* @__PURE__ */ new Map();
  const polledAt = /* @__PURE__ */ new Map();
  const prune = (session, now) => {
    const last = polledAt.get(session);
    if (last === void 0 || now - last < DROP_AFTER_MS) return;
    queued.delete(session);
    polledAt.delete(session);
  };
  return {
    send(session, text, now = Date.now()) {
      prune(session, now);
      const msg = { id: randomUUID3(), session, text, ts: now };
      queued.set(session, [...queued.get(session) ?? [], msg]);
      return { msgId: msg.id };
    },
    take(session, now = Date.now()) {
      prune(session, now);
      polledAt.set(session, now);
      return [...queued.get(session) ?? []];
    },
    ack(id) {
      for (const [session, list] of queued) {
        const rest = list.filter((m) => m.id !== id);
        if (rest.length === list.length) continue;
        if (rest.length === 0) queued.delete(session);
        else queued.set(session, rest);
        return true;
      }
      return false;
    },
    reachable(session, now = Date.now()) {
      const last = polledAt.get(session);
      return last !== void 0 && now - last < HEARTBEAT_MS;
    }
  };
}

// src/server/brief.ts
import { execFile as execFile2 } from "node:child_process";

// src/shared/brief.ts
var BRIEF_WINDOW_MIN = 5;
var BRIEF_HEADS = ["NOW", "WAITING", "NEXT"];
var BRIEF_PROMPT_CAP = 24e3;
var INSTRUCTIONS = `You are writing the standing brief for an operator watching a team of Claude Code agents.

Write exactly three paragraphs, each on its own line, in this form and nothing else:

NOW: what is being worked on right now and what has been found.
WAITING: what waits on the operator, who is idle, who failed.
NEXT: what unblocks what, and whose move it is.

Rules: two or three sentences per paragraph. If the material below is empty or says nothing happened, write that plainly in one short sentence per paragraph \u2014 never ask for more material, never address the reader, never speculate about what might be happening. You are writing for a screen, not answering a request. Plain past/present tense, no headings beyond the three labels, no bullet lists, no preamble, no closing remark. Name agents and task ids as they appear below. State only what the material supports \u2014 this is a reading of the transcripts, not a guess about intent.`;
function taskBlock(tasks) {
  if (tasks.length === 0) return "TASK LIST\n(empty)";
  const lines = tasks.map((t) => {
    const owner = t.owner ? `owner ${t.owner}` : "unclaimed";
    const open = (t.openBlockedBy ?? t.blockedBy).filter(Boolean);
    const blocked = open.length > 0 ? ` \xB7 blocked by ${open.join(", ")}` : "";
    return `- ${t.id} [${t.state}] ${owner}${blocked} \u2014 ${t.subject}`;
  });
  return `TASK LIST
${lines.join("\n")}`;
}
function agentBlock(agent, since) {
  const head = `## ${agent.name} \u2014 ${agent.agentType || "teammate"} \xB7 ${agent.model} \xB7 ${agent.status}`;
  const recent = agent.transcript.filter((l) => l.ts >= since);
  const body = recent.length === 0 ? "(nothing in the window)" : recent.map((l) => `${l.marker} ${l.text}`).join("\n");
  return `${head}
${body}`;
}
function briefPrompt(agents, tasks, now, windowMin = BRIEF_WINDOW_MIN) {
  const since = now - windowMin * 6e4;
  const fixed = `${INSTRUCTIONS}

${taskBlock(tasks)}

TRANSCRIPTS \u2014 the last ${windowMin} minutes
`;
  const budget = Math.max(0, BRIEF_PROMPT_CAP - fixed.length);
  const blocks = [];
  let used = 0;
  for (const agent of agents) {
    const block = agentBlock(agent, since);
    const trimmed = block.length > budget - used ? `${block.slice(0, Math.max(0, budget - used))}\u2026` : block;
    if (trimmed.length === 0) break;
    blocks.push(trimmed);
    used += trimmed.length + 2;
    if (used >= budget) break;
  }
  return `${fixed}${blocks.join("\n\n")}`;
}
function markOf(text, head) {
  const re = new RegExp(`(?:^|\\n)[ \\t]*[*_#>]{0,4}[ \\t]*${head}[*_]{0,2}[ \\t]*[:\\-\\u2014]?[ \\t]*`, "i");
  const m = re.exec(text);
  return m ? { start: m.index, body: m.index + m[0].length } : null;
}
function parseBrief(raw) {
  const text = raw.trim();
  const marks = BRIEF_HEADS.map((head) => ({ head, mark: markOf(text, head) }));
  if (marks.every((m) => m.mark === null)) {
    return BRIEF_HEADS.map((head) => ({ head, text: head === "NOW" ? text : "" }));
  }
  return marks.map(({ head, mark }, i) => {
    if (!mark) return { head, text: "" };
    const next = marks.slice(i + 1).find((m) => m.mark !== null && m.mark.start > mark.start);
    const body = text.slice(mark.body, next?.mark?.start);
    return { head, text: body.trim().replace(/\s+/g, " ") };
  });
}
function taskSignature(tasks) {
  return tasks.map((t) => `${t.id}:${t.state}:${t.owner ?? ""}`).sort().join("|");
}
function briefSignature(agents, tasks) {
  const roster = agents.map((a) => `${a.name}:${a.status}:${a.transcript.filter((l) => l.marker === "!").length}`).sort().join("|");
  return `${taskSignature(tasks)}#${roster}`;
}
function briefHasMaterial(agents, tasks, now, windowMin = BRIEF_WINDOW_MIN) {
  if (tasks.length > 0) return true;
  const since = now - windowMin * 6e4;
  return agents.some((a) => a.transcript.some((l) => l.ts >= since));
}

// src/server/brief.ts
var BRIEF_MODEL = "haiku";
var TIMEOUT_MS = 9e4;
var MIN_GAP_MS = 6e4;
async function runClaude(prompt) {
  const stdout = await new Promise((resolve, reject) => {
    const child = execFile2(
      "claude",
      [
        "-p",
        prompt,
        "--model",
        BRIEF_MODEL,
        "--tools",
        "",
        "--output-format",
        "json",
        // Without it every brief is saved as a session in the folder the console
        // runs from, and fills that folder's picker with one-shot runs.
        "--no-session-persistence"
      ],
      {
        timeout: TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        // Measured: extended thinking spends ~445 tokens and 4.4s of API time
        // deliberating over three paragraphs, for no gain in the text. Off, the
        // call drops from 6.8s to 2.4s and from $0.015 to $0.005 warm.
        env: { ...process.env, MAX_THINKING_TOKENS: "0" }
      },
      (err, out) => err ? reject(err) : resolve(out)
    );
    child.stdin?.end();
  });
  const raw = JSON.parse(stdout);
  const text = typeof raw.result === "string" ? raw.result : "";
  if (raw.is_error === true || text === "") throw new Error("claude -p returned no text");
  const num4 = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
  return {
    text,
    model: Object.keys(raw.modelUsage ?? {})[0] ?? BRIEF_MODEL,
    // Every class of input token, not the bare `input_tokens`: the CLI's own
    // system prompt arrives as cache traffic, so a run that read 44k reports 10
    // on that field alone — a wrong readout rather than a terse one.
    in: num4(raw.usage?.input_tokens) + num4(raw.usage?.cache_creation_input_tokens) + num4(raw.usage?.cache_read_input_tokens),
    out: num4(raw.usage?.output_tokens),
    costUsd: num4(raw.total_cost_usd)
  };
}
function createBriefs(deps) {
  const run2 = deps.run ?? runClaude;
  const now = deps.now ?? Date.now;
  const minGapMs = deps.minGapMs ?? MIN_GAP_MS;
  const enabled = deps.enabled ?? (() => true);
  let brief;
  let inFlight = null;
  let lastRunAt = 0;
  const generate = (input) => {
    if (!enabled()) return Promise.reject(new Error("no brief for this session"));
    if (inFlight) return inFlight;
    const signature = briefSignature(input.agents, input.tasks);
    const started = now();
    lastRunAt = started;
    brief = {
      model: brief?.model ?? BRIEF_MODEL,
      generatedAt: brief?.generatedAt ?? started,
      inputs: { transcripts: input.agents.length, tasks: input.tasks.length, windowMin: BRIEF_WINDOW_MIN },
      paragraphs: brief?.paragraphs ?? [],
      usage: brief?.usage ?? { in: 0, out: 0, costUsd: 0 },
      pending: true,
      signature: brief?.signature ?? signature
    };
    deps.publish();
    inFlight = (async () => {
      try {
        const out = await run2(briefPrompt(input.agents, input.tasks, started));
        brief = {
          model: out.model,
          generatedAt: now(),
          inputs: { transcripts: input.agents.length, tasks: input.tasks.length, windowMin: BRIEF_WINDOW_MIN },
          paragraphs: parseBrief(out.text),
          usage: { in: out.in, out: out.out, costUsd: out.costUsd },
          pending: false,
          signature
        };
      } catch (err) {
        logError("brief", err);
        brief = {
          ...brief,
          pending: false,
          // The signature rides along in the spread, so it stays the one the
          // paragraphs on screen were written against — a failed run read
          // nothing and must not claim the task list it was asked about.
          error: err.message
        };
      } finally {
        inFlight = null;
        deps.publish();
      }
      return brief;
    })();
    return inFlight;
  };
  return {
    current: () => enabled() ? brief : void 0,
    generate,
    observe(input, watched) {
      if (!enabled()) return;
      if (!watched) return;
      if (!brief) {
        if (briefHasMaterial(input.agents, input.tasks, now())) void generate(input);
        return;
      }
      if (brief.pending) return;
      if (brief.signature === briefSignature(input.agents, input.tasks)) return;
      if (now() - lastRunAt < minGapMs) return;
      void generate(input);
    }
  };
}

// src/server/stream.ts
var COALESCE_MS = 250;
var HEARTBEAT_MS2 = 15e3;
function frame(event, state) {
  return `event: ${event}
data: ${JSON.stringify(state)}

`;
}
function createStream(snapshot, coalesceMs = COALESCE_MS) {
  const clients = /* @__PURE__ */ new Map();
  let timer = null;
  let lastFlush = 0;
  let closed = false;
  const flush = () => {
    if (clients.size === 0) return;
    try {
      const payload = frame("state", snapshot());
      for (const res of clients.keys()) res.write(payload);
    } catch (err) {
      logError("stream flush", err);
    }
  };
  const heartbeat = setInterval(() => {
    for (const res of clients.keys()) res.write(": keepalive\n\n");
  }, HEARTBEAT_MS2);
  heartbeat.unref?.();
  return {
    subscribe(res, who = {}) {
      if (closed) {
        res.end();
        return;
      }
      if (res.destroyed) return;
      const first = frame("snapshot", snapshot());
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no"
      });
      res.write(first);
      clients.set(res, who);
      res.on("close", () => clients.delete(res));
    },
    release(keep) {
      const out = [];
      for (const [res, who] of clients) {
        if (keep(who)) continue;
        clients.delete(res);
        out.push({ res, who });
      }
      return out;
    },
    retag(tab, session) {
      let found = false;
      for (const [res, who] of clients) {
        if (who.tab !== tab) continue;
        clients.set(res, { ...who, session });
        found = true;
      }
      return found;
    },
    adopt(res, who = {}) {
      if (closed) {
        res.end();
        return;
      }
      if (res.destroyed) return;
      try {
        res.write(frame("snapshot", snapshot()));
      } catch (err) {
        logError("stream adopt", err);
        res.end();
        return;
      }
      clients.set(res, who);
      res.on("close", () => clients.delete(res));
    },
    publish() {
      if (closed || timer) return;
      const wait = Math.max(0, coalesceMs - (Date.now() - lastFlush));
      timer = setTimeout(() => {
        timer = null;
        lastFlush = Date.now();
        flush();
      }, wait);
      timer.unref?.();
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      clearInterval(heartbeat);
      for (const res of clients.keys()) res.end();
      clients.clear();
    },
    get clients() {
      return clients.size;
    }
  };
}

// src/shared/workflow-usage.ts
function emptyWorkflowUsageFold() {
  return { agents: /* @__PURE__ */ new Map(), where: /* @__PURE__ */ new Map() };
}
var WORKFLOW_AGENT_FILE = /^agent-(a[0-9a-f]{16})\.jsonl$/;
function workflowAgentIdOf(basename) {
  return WORKFLOW_AGENT_FILE.exec(basename)?.[1] ?? null;
}
function foldWorkflowAgentRecords(fold, agentId, records) {
  const facts = fold.where.get(agentId) ?? emptyFacts();
  fold.where.set(agentId, facts);
  foldFacts(facts, records);
  let turns = fold.agents.get(agentId);
  if (!turns) {
    turns = /* @__PURE__ */ new Map();
    fold.agents.set(agentId, turns);
  }
  for (const rec of records) {
    if (rec.type !== "assistant" || rec.isApiErrorMessage === true) continue;
    const usage = rec.message?.usage;
    if (!usage) continue;
    const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
    if (Number.isNaN(ts)) continue;
    const messageId = rec.message?.id ?? rec.uuid ?? "";
    if (!messageId) continue;
    const best = turns.get(messageId);
    if (best && best.usage.output_tokens >= (usage.output_tokens ?? 0)) continue;
    turns.set(messageId, { ts, model: rec.message?.model ?? "", usage });
  }
}
var recordsOf2 = (turns) => [...turns].map(([messageId, t]) => ({ messageId, model: t.model, usage: t.usage }));
var TOTAL = (split) => split.in + split.out + split.cacheWrite + split.cacheRead;
var emptySplit = () => ({
  in: 0,
  out: 0,
  cacheWrite: 0,
  cacheWrite1h: 0,
  cacheRead: 0
});
function burnOf(turns) {
  const sorted = [...turns].sort((a, b) => a.ts - b.ts);
  if (sorted.length === 0) return { startedAt: 0, stepMs: 1, cumulative: [] };
  const startedAt = sorted[0]?.ts ?? 0;
  const endedAt = sorted[sorted.length - 1]?.ts ?? startedAt;
  const span = endedAt - startedAt;
  const stepMs = span <= 0 ? 1 : Math.ceil(span / WORKFLOW_BURN_SAMPLES);
  const buckets = span <= 0 ? 1 : Math.min(WORKFLOW_BURN_SAMPLES, Math.floor(span / stepMs) + 1);
  const perBucket = new Array(buckets).fill(0);
  for (const turn of sorted) {
    const at = Math.min(buckets - 1, Math.floor((turn.ts - startedAt) / stepMs));
    perBucket[at] += TOTAL(splitTok([{ messageId: "", model: turn.model, usage: turn.usage }]));
  }
  const cumulative = [];
  let running = 0;
  for (const tokens of perBucket) {
    running += tokens;
    cumulative.push(running);
  }
  return { startedAt, stepMs, cumulative };
}
function workflowUsageOf(runId, fold) {
  const agents = [];
  let split = emptySplit();
  const turns = [];
  for (const [agentId, byMessage] of fold.agents) {
    if (byMessage.size === 0) continue;
    const rows = recordsOf2(byMessage);
    const own = splitTok(rows);
    split = addSplits(split, own);
    for (const turn of byMessage.values()) turns.push(turn);
    const model = [...byMessage.values()].sort((a, b) => a.ts - b.ts).at(-1)?.model;
    const facts = fold.where.get(agentId);
    agents.push({
      agentId,
      split: own,
      ...model ? { model } : {},
      ...facts && (facts.cwd !== void 0 || facts.edited.length > 0) ? { where: { ...facts.cwd !== void 0 ? { cwd: facts.cwd } : {}, edited: [...facts.edited] } } : {}
    });
  }
  return { runId, agents, split, burn: burnOf(turns) };
}
function attachWorkflowUsage(agents, payload) {
  const byId = new Map(payload.agents.map((a) => [a.agentId, a]));
  const merged = agents.map((agent) => {
    const own = byId.get(agent.agentId);
    if (!own) return agent;
    return {
      ...agent,
      tokenSplit: own.split,
      // The snapshot's model wins when there is one: it is what the runtime
      // resolved, where the transcript reports what a given turn ran on.
      ...agent.model || !own.model ? {} : { model: own.model }
    };
  });
  const perPhase = /* @__PURE__ */ new Map();
  for (const agent of agents) {
    const own = byId.get(agent.agentId);
    if (!own || agent.phaseIndex === void 0) continue;
    perPhase.set(agent.phaseIndex, addSplits(perPhase.get(agent.phaseIndex) ?? emptySplit(), own.split));
  }
  return {
    usage: {
      split: payload.split,
      byPhase: [...perPhase].sort((a, b) => a[0] - b[0]).map(([phaseIndex, split]) => ({ phaseIndex, split })),
      burn: payload.burn,
      agentsMeasured: payload.agents.length
    },
    agents: merged
  };
}

// src/server/workflow.ts
function placeAgent(live, agent, facts, deps) {
  const dispatched = agent.label ? agent.phaseTitle ? `${agent.label} \xB7 ${agent.phaseTitle}` : agent.label : void 0;
  const work = workOf({
    dispatched,
    prompt: agent.prompt,
    tool: agent.state === "run" ? agent.lastTool : void 0,
    unreported: live && !agent.label
  });
  const where = whereOf(facts, deps.sessionFolder ?? "", deps.repoOf ?? (() => void 0));
  if (!work && !where) return agent;
  return { ...agent, ...work ? { work } : {}, ...where ? { where } : {} };
}
function foldWorkflows(events, deps = {}) {
  const byRun = /* @__PURE__ */ new Map();
  const usage = /* @__PURE__ */ new Map();
  for (const event of events) {
    if (event.kind === "workflow-usage") {
      const payload = event.payload;
      if (payload?.runId) usage.set(payload.runId, payload);
      continue;
    }
    if (event.kind !== "workflow") continue;
    const run2 = event.payload;
    const runId = run2?.runId;
    if (!runId) continue;
    if (run2.live && byRun.get(runId)?.live === false) continue;
    byRun.set(runId, run2);
  }
  const runs = [...byRun.values()].map((run2) => {
    const measured = usage.get(run2.runId);
    const attached = measured && measured.agents.length > 0 ? attachWorkflowUsage(run2.agents, measured) : void 0;
    const base = attached ? { ...run2, agents: attached.agents, usage: attached.usage } : run2;
    const facts = new Map((measured?.agents ?? []).map((a) => [a.agentId, a.where]));
    return { ...base, agents: base.agents.map((a) => placeAgent(run2.live, a, facts.get(a.agentId), deps)) };
  });
  return runs.sort((a, b) => (b.startedAt ?? -1) - (a.startedAt ?? -1));
}
function modeOf(teamAgents, runs) {
  return teamAgents < 2 && runs.length > 0 ? "workflow" : "team";
}

// src/server/http.ts
import http from "node:http";
import { promises as fs } from "node:fs";
import path3 from "node:path";
var READ_ONLY_BODY = {
  error: "read-only",
  message: "the console was started with --read-only; control routes are disabled"
};
var NO_BUNDLE_BODY = {
  error: "no build",
  message: "dist/web is missing \u2014 run `npm run build` first"
};
var FORBIDDEN_BODY = {
  error: "forbidden",
  message: "the console only answers same-origin requests from this machine"
};
var UNSUPPORTED_MEDIA_BODY = {
  error: "unsupported media type",
  message: "content-type: application/json is required"
};
var UNSUPPORTED_BODY = { error: "unsupported", message: "this harness has no messaging" };
var BAD_SEGMENT_BODY = {
  error: "bad request",
  message: "name must match /^[A-Za-z0-9_-]+$/"
};
var DEFAULT_WEB_DIST = path3.join(PLUGIN_DIR, "dist", "web");
var MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};
function contentTypeFor(file) {
  return MIME_TYPES[path3.extname(file).toLowerCase()] ?? "application/octet-stream";
}
async function serveWebBundle(res, webDist, route) {
  const isAsset = route.startsWith("/assets/");
  const target = path3.join(webDist, isAsset ? route : "index.html");
  if (!target.startsWith(path3.join(webDist, path3.sep))) {
    json(res, 404, { error: "not found", message: `no route for GET ${route}` });
    return;
  }
  try {
    const data = await fs.readFile(target);
    res.writeHead(200, {
      "content-type": contentTypeFor(target),
      "content-length": data.length
    });
    res.end(data);
  } catch {
    if (isAsset) {
      json(res, 404, { error: "not found", message: `no route for GET ${route}` });
    } else {
      json(res, 503, NO_BUNDLE_BODY);
    }
  }
}
var AGENT_ROUTE = /^\/api\/agents\/([^/]+)\/(message|interrupt|stop|respawn)$/;
var PLAN_ROUTE = /^\/api\/plans\/([^/]+)\/(approve|reject)$/;
var PERMIT_ROUTE = /^\/api\/permits\/([^/]+)\/(allow|deny)$/;
var OUTBOX_ROUTE = /^\/api\/outbox\/([^/]+)$/;
var OUTBOX_ACK_ROUTE = /^\/api\/outbox\/([^/]+)\/ack$/;
var WORKFLOW_SCRIPT_ROUTE = /^\/api\/workflow\/([^/]+)\/script$/;
var TEAM_SELECT_ROUTE = /^\/api\/teams\/([^/]+)\/select$/;
var SESSION_SELECT_ROUTE = /^\/api\/select-session\/([^/]+)$/;
var SESSION_BRIEF_ROUTE = /^\/api\/sessions\/([^/]+)\/brief$/;
var SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;
function decodeSegment(raw) {
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return SAFE_SEGMENT.test(decoded) ? decoded : null;
}
var tabId = (raw) => typeof raw === "string" && SAFE_SEGMENT.test(raw) ? raw : void 0;
var LOCAL_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
function isLocalHost(host) {
  if (!host) return false;
  try {
    return LOCAL_HOSTS.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}
function isLocalOrigin(origin) {
  if (origin === void 0) return true;
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}
function isJsonBody(contentType) {
  return (contentType ?? "").split(";")[0].trim().toLowerCase() === "application/json";
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) });
  res.end(payload);
}
var str2 = (v) => typeof v === "string" ? v : void 0;
var isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function answersFor(heldInput, rawAnswers) {
  if (!isPlainObject(heldInput) || !Array.isArray(heldInput.questions) || !isPlainObject(rawAnswers)) return void 0;
  const questionTexts = new Set(
    heldInput.questions.map((q) => isPlainObject(q) ? str2(q.question) : void 0).filter((q) => q !== void 0)
  );
  const answers = {};
  for (const [key2, value] of Object.entries(rawAnswers)) {
    if (typeof value === "string" && questionTexts.has(key2)) answers[key2] = value;
  }
  return Object.keys(answers).length > 0 ? answers : void 0;
}
function createHttpHandler(deps) {
  const leadName = deps.leadName ?? "team-lead";
  const webDist = deps.webDist ?? DEFAULT_WEB_DIST;
  const team = () => deps.state().teamName;
  return (req, res) => {
    void (async () => {
      try {
        const method = req.method ?? "GET";
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const route = url.pathname;
        if (!isLocalHost(req.headers.host)) {
          json(res, 403, FORBIDDEN_BODY);
          return;
        }
        if (method === "POST") {
          if (!isLocalOrigin(req.headers.origin)) {
            json(res, 403, FORBIDDEN_BODY);
            return;
          }
          if (!isJsonBody(req.headers["content-type"])) {
            json(res, 415, UNSUPPORTED_MEDIA_BODY);
            return;
          }
        }
        if (method === "GET" && route === "/stream") {
          const session = url.searchParams.get("session");
          const target = session && deps.streamFor ? await deps.streamFor(session) : deps.stream;
          if (!target) {
            json(res, 404, { error: "not found", message: `no session ${session}` });
            return;
          }
          const tab = tabId(url.searchParams.get("tab"));
          target.subscribe(res, { ...session ? { session } : {}, ...tab ? { tab } : {} });
          return;
        }
        if (method === "GET" && route === "/health") {
          const s = deps.state();
          json(res, 200, {
            ok: true,
            team: s.teamName,
            agents: s.agents.length,
            version: s.build?.version,
            build: s.build?.kind,
            sha: s.build?.sha,
            watching: s.watching,
            tabs: deps.stream.clients
          });
          return;
        }
        if (method === "GET" && route === "/api/history" && deps.history) {
          const agent = url.searchParams.get("agent") ?? "";
          if (!agent) {
            json(res, 400, { error: "bad request", message: "agent is required" });
            return;
          }
          json(res, 200, { agent, lines: deps.history(agent) });
          return;
        }
        if (method === "GET" && route === "/api/line" && deps.lineText) {
          const agent = url.searchParams.get("agent") ?? "";
          const id = url.searchParams.get("id") ?? "";
          if (!agent || !id) {
            json(res, 400, { error: "bad request", message: "agent and id are required" });
            return;
          }
          const text = deps.lineText(agent, id);
          if (text === void 0) {
            json(res, 404, { error: "not found", message: "no stored record for that line" });
            return;
          }
          json(res, 200, { id, text });
          return;
        }
        if (method === "GET" && route === "/api/plan-task" && deps.planTask) {
          const n = Number(url.searchParams.get("n"));
          if (!Number.isInteger(n) || n < 1) {
            json(res, 400, { error: "bad request", message: "n must be a task number" });
            return;
          }
          const text = deps.planTask(n);
          if (text === void 0) {
            json(res, 404, { error: "not found", message: "no plan, or no such task in it" });
            return;
          }
          json(res, 200, { n, text });
          return;
        }
        if (method === "GET" && deps.workflowScript && WORKFLOW_SCRIPT_ROUTE.test(route)) {
          const runId = decodeSegment(WORKFLOW_SCRIPT_ROUTE.exec(route)[1]);
          if (!runId) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const found = await deps.workflowScript(runId);
          if (!found) {
            json(res, 404, { error: "not found", message: `no source on disk for ${runId}` });
            return;
          }
          json(res, 200, { runId, ...found });
          return;
        }
        if (method === "POST" && (route === "/hook" || route === "/statusline" || route === "/substatus")) {
          const body2 = await readBody(req);
          const harness = url.searchParams.get("harness") ?? void 0;
          const gone = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) gone.abort();
          });
          const out = route === "/hook" ? await deps.hooks.hook(body2, gone.signal, harness) : route === "/statusline" ? await deps.hooks.statusline(body2, harness) : await deps.hooks.substatus(body2, harness);
          deps.stream.publish();
          json(res, out.status, out.body);
          return;
        }
        const outboxMatch = method === "GET" ? OUTBOX_ROUTE.exec(route) : null;
        if (outboxMatch) {
          const session = decodeSegment(outboxMatch[1]);
          if (session === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const was = deps.outbox.reachable(session);
          const messages = deps.outbox.take(session).map(({ id, text, ts }) => ({ id, text, ts }));
          if (!was) deps.stream.publish();
          json(res, 200, { messages });
          return;
        }
        if (method === "GET" && route === "/api/sessions" && deps.listPast) {
          json(res, 200, { sessions: await deps.listPast() });
          return;
        }
        if (method === "GET" && !route.startsWith("/api/")) {
          await serveWebBundle(res, webDist, route);
          return;
        }
        if (method !== "POST" || !route.startsWith("/api/")) {
          json(res, 404, { error: "not found", message: `no route for ${method} ${route}` });
          return;
        }
        const selectMatch = TEAM_SELECT_ROUTE.exec(route);
        const sessionMatch = SESSION_SELECT_ROUTE.exec(route);
        const selectSession = deps.selectSession;
        const select = selectMatch && deps.selectTeam ? { raw: selectMatch[1], key: "team", run: deps.selectTeam } : sessionMatch && selectSession ? {
          raw: sessionMatch[1],
          key: "session",
          run: async (id) => selectSession(id, tabId((await readBody(req)).tab))
        } : null;
        if (select) {
          const name = decodeSegment(select.raw);
          if (name === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const out = await select.run(name);
          if (out.ok) {
            json(res, 200, { ok: true, [select.key]: name, changed: out.changed });
          } else if (out.reason === "busy") {
            json(res, 409, { error: "switch in progress", message: out.message });
          } else {
            json(res, 404, { error: "not found", message: out.message });
          }
          return;
        }
        if (deps.readOnly) {
          json(res, 409, READ_ONLY_BODY);
          return;
        }
        const briefMatch = SESSION_BRIEF_ROUTE.exec(route);
        if (briefMatch && deps.generateBrief) {
          const id = decodeSegment(briefMatch[1]);
          if (id === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          if (deps.briefEnabled && !deps.briefEnabled()) {
            json(res, 409, { error: "unsupported", message: "this harness has no brief" });
            return;
          }
          const out = await deps.generateBrief(id);
          if (!out) {
            json(res, 404, { error: "not found", message: `no session ${id} on this console` });
            return;
          }
          json(res, 200, out);
          return;
        }
        if (route === "/api/shutdown") {
          json(res, 200, {});
          setTimeout(() => deps.onShutdown?.(), 50).unref?.();
          return;
        }
        const body = await readBody(req);
        const timestamp = (/* @__PURE__ */ new Date()).toISOString();
        const ackMatch = OUTBOX_ACK_ROUTE.exec(route);
        if (ackMatch) {
          const id = decodeSegment(ackMatch[1]);
          if (id === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          if (!deps.outbox.ack(id)) {
            json(res, 404, { error: "not found", message: `no queued message ${id}` });
            return;
          }
          json(res, 200, {});
          return;
        }
        const agentMatch = AGENT_ROUTE.exec(route);
        if (agentMatch) {
          const name = decodeSegment(agentMatch[1]);
          if (name === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const messaging = deps.messaging?.();
          if (!messaging) {
            json(res, 409, UNSUPPORTED_BODY);
            return;
          }
          const action = agentMatch[2];
          if (action === "message") {
            const text = str2(body.text);
            if (!text) {
              json(res, 400, { error: "bad request", message: "text is required" });
              return;
            }
            const session = deps.leadSessionId?.();
            if (name === leadName && session && deps.outbox.reachable(session)) {
              const out3 = deps.outbox.send(session, text);
              deps.stream.publish();
              json(res, 200, out3);
              return;
            }
            const out2 = await messaging.send(team(), name, {
              text,
              summary: str2(body.summary),
              from: name === leadName ? CONSOLE_SENDER : leadName
            });
            deps.stream.publish();
            json(res, 200, out2);
            return;
          }
          if (action === "respawn") {
            const out2 = await messaging.send(team(), leadName, {
              text: `Teammate ${name} needs respawning. Re-spawn it with the same role and prompt.`,
              summary: `respawn ${name}`,
              from: leadName
            });
            deps.stream.publish();
            json(res, 200, out2);
            return;
          }
          const out = await messaging.send(team(), name, {
            text: JSON.stringify({ type: "shutdown_request", reason: action, from: leadName, timestamp }),
            summary: `${action} ${name}`,
            from: leadName
          });
          deps.stream.publish();
          json(res, 200, out);
          return;
        }
        const planMatch = PLAN_ROUTE.exec(route);
        if (planMatch) {
          const requestId = decodeSegment(planMatch[1]);
          if (requestId === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const messaging = deps.messaging?.();
          if (!messaging) {
            json(res, 409, UNSUPPORTED_BODY);
            return;
          }
          const approved = planMatch[2] === "approve";
          const card = deps.state().needsYou.find((n) => n.id === requestId);
          if (!card) {
            json(res, 404, { error: "not found", message: `no pending plan ${requestId}` });
            return;
          }
          if (card.kind !== "plan") {
            json(res, 404, {
              error: "not found",
              message: `${requestId} is a ${card.kind} card, not a plan`
            });
            return;
          }
          if (!SAFE_SEGMENT.test(card.agent)) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const out = await messaging.send(team(), card.agent, {
            text: JSON.stringify({
              type: "plan_approval_response",
              requestId,
              approved,
              feedback: str2(body.feedback),
              timestamp
            }),
            summary: `plan ${approved ? "approved" : "rejected"}`,
            from: leadName
          });
          deps.stream.publish();
          json(res, 200, out);
          return;
        }
        const permitMatch = PERMIT_ROUTE.exec(route);
        if (permitMatch) {
          const id = decodeSegment(permitMatch[1]);
          if (id === null) {
            json(res, 400, BAD_SEGMENT_BODY);
            return;
          }
          const decision = permitMatch[2] === "allow" ? "allow" : "deny";
          let updatedInput;
          if (decision === "allow") {
            const held = deps.permits.list().find((p) => p.id === id);
            const answers = held?.toolName === "AskUserQuestion" ? answersFor(held.input, body.answers) : void 0;
            if (answers) updatedInput = { ...held.input, answers };
          }
          const ok = deps.permits.resolve(id, decision, str2(body.reason), updatedInput);
          if (!ok) {
            json(res, 404, { error: "not found", message: `no held permit ${id}` });
            return;
          }
          deps.stream.publish();
          json(res, 200, {});
          return;
        }
        json(res, 404, { error: "not found", message: `no route for ${method} ${route}` });
      } catch (err) {
        json(res, 500, { error: "server error", message: err.message });
      }
    })();
  };
}
function createBootingServer() {
  return http.createServer((_req, res) => {
    res.writeHead(503, { "content-type": "application/json" });
    res.end("{}");
  });
}
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server.address().port));
  });
}

// src/server/build-info.ts
import { promises as fs3 } from "node:fs";
import path5 from "node:path";

// src/server/watch/jsonfile.ts
import { promises as fs2 } from "node:fs";
import path4 from "node:path";

// src/server/watch/root.ts
import { watch } from "node:fs";
function watchRoot(root, onEvent) {
  let watcher;
  try {
    watcher = watch(root, { recursive: true }, (eventType, filename) => {
      if (eventType !== "rename" && eventType !== "change") return;
      if (!filename) return;
      onEvent(filename.toString());
    });
  } catch (err) {
    if (err.code === "ENOENT") {
      logInfo(`no ${root} yet \u2014 the reconciliation sweep will pick it up if it appears`);
    } else {
      logError(`cannot watch ${root} \u2014 falling back to the reconciliation sweep`, err);
    }
    return { close() {
    } };
  }
  debug("watchRoot", `watching ${root}`);
  watcher.on("error", (err) => logError(`watcher for ${root} failed`, err));
  return {
    close() {
      watcher.close();
    }
  };
}

// src/server/watch/jsonfile.ts
var RETRY_DELAY_MS = 20;
var DEBOUNCE_MS = 15;
function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
async function readJsonSafe(filePath) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return JSON.parse(await fs2.readFile(filePath, "utf8"));
    } catch {
      if (attempt === 0) await delay(RETRY_DELAY_MS);
    }
  }
  return null;
}
function watchJsonTree(root, onChange) {
  const timers = /* @__PURE__ */ new Map();
  let closed = false;
  const watcher = watchRoot(root, (filename) => {
    if (!filename.endsWith(".json")) return;
    const full = path4.join(root, filename);
    const pending = timers.get(full);
    if (pending) clearTimeout(pending);
    timers.set(
      full,
      setTimeout(() => {
        timers.delete(full);
        if (!closed) onChange(full);
      }, DEBOUNCE_MS)
    );
  });
  return {
    close() {
      closed = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      watcher.close();
    }
  };
}

// src/server/build-info.ts
function isOlderBuild(running, candidate) {
  const a = running.split(".").map(Number);
  const b = candidate.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}
function pluginRootOf(entry) {
  const up = path5.resolve(path5.dirname(entry), "..");
  return path5.basename(up) === "dist" ? path5.dirname(up) : path5.resolve(up, "..", "plugin");
}
async function installedVersion(claudeHome) {
  const doc = await readJsonSafe(
    path5.join(claudeHome, "plugins", "installed_plugins.json")
  );
  let newest;
  for (const [key2, installs] of Object.entries(doc?.plugins ?? {})) {
    if (!key2.startsWith("team8-ai@") || !Array.isArray(installs)) continue;
    for (const install of installs) {
      const v = install?.version;
      if (typeof v === "string" && (newest === void 0 || isOlderBuild(newest, v))) newest = v;
    }
  }
  return newest;
}
async function shaOf(repo) {
  try {
    const head = (await fs3.readFile(path5.join(repo, ".git", "HEAD"), "utf8")).trim();
    const ref = /^ref: (.+)$/.exec(head)?.[1];
    const sha = ref ? (await fs3.readFile(path5.join(repo, ".git", ref), "utf8")).trim() : head;
    return /^[0-9a-f]{7,}$/.test(sha) ? sha.slice(0, 7) : void 0;
  } catch {
    return void 0;
  }
}
function withInstalled(info, installed) {
  return {
    ...info,
    installed,
    stale: info.kind === "installed" && installed !== void 0 && isOlderBuild(info.version, installed)
  };
}
async function readBuildInfo(entry, claudeHome) {
  const root = pluginRootOf(entry);
  const manifest = await readJsonSafe(path5.join(root, ".claude-plugin", "plugin.json"));
  const version = typeof manifest?.version === "string" ? manifest.version : "0.0.0";
  const kind = root.startsWith(path5.join(claudeHome, "plugins", "cache") + path5.sep) ? "installed" : "dev";
  const sha = kind === "dev" ? await shaOf(path5.dirname(root)) : void 0;
  return withInstalled({ version, kind, ...sha ? { sha } : {}, stale: false }, await installedVersion(claudeHome));
}

// src/server/console-record.ts
import { promises as fs4 } from "node:fs";
import path6 from "node:path";
function recordPathFor(dbPath, port) {
  return path6.join(path6.dirname(dbPath), `console-${port}.json`);
}
var seq = 0;
async function writeConsoleRecord(file, record) {
  await fs4.mkdir(path6.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${++seq}.tmp`;
  await fs4.writeFile(tmp, JSON.stringify(record));
  await fs4.rename(tmp, file);
}

// src/server/setup.ts
import { promises as fs6 } from "node:fs";
import path7 from "node:path";
import { execFile as execFile3 } from "node:child_process";
import { promisify as promisify2 } from "node:util";

// src/server/atomic-write.ts
import { promises as fs5 } from "node:fs";
import { randomUUID as randomUUID4 } from "node:crypto";
async function atomicWrite(filePath, data) {
  const tmp = `${filePath}.${process.pid}.${randomUUID4()}.tmp`;
  await fs5.writeFile(tmp, data, "utf8");
  await fs5.rename(tmp, filePath);
}

// src/server/setup.ts
var run = promisify2(execFile3);
var PINNED_CLAUDE_VERSION = "2.1.231";
var HOOK_TIMEOUT_SECONDS = 5;
var PERMISSION_HOOK_TIMEOUT_SECONDS = DEFAULT_PERMISSION_TIMEOUT_MS / 1e3;
var LAUNCH_HOOK_TIMEOUT_SECONDS = 5;
var TASK_GATE_SCRIPT = path7.join(PLUGIN_DIR, "bin", "task-gate.sh");
var AGENT_GATE_SCRIPT = path7.join(PLUGIN_DIR, "bin", "agent-gate.sh");
var INBOX_DELIVER_SCRIPT = path7.join(PLUGIN_DIR, "dist", "hooks", "inbox-deliver.js");
var BACKUP_FILE = "team8-ai.backup.json";
var SUBAGENT_PROMPT_CACHE_TTL = "1h";
var MODEL_FORCE_WARNING = "CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1 overrides every per-task model team8-ai assigns";
var AGENT_ENV_VARS = [
  "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS",
  "CLAUDE_CODE_ENABLE_TODO_TOOLS"
];
var HOOK_EVENTS = [
  "PreToolUse",
  "PostToolUse",
  "PermissionRequest",
  "UserPromptSubmit",
  "Notification",
  "Stop",
  "SubagentStop",
  "SessionStart",
  "SessionEnd",
  "PreCompact"
];
var MATCHER_EVENTS = /* @__PURE__ */ new Set(["PreToolUse", "PostToolUse", "PermissionRequest"]);
var CONSOLE_HOOK_URL = /^http:\/\/127\.0\.0\.1:\d+\/hook$/;
var CONSOLE_HOOK_COMMAND_URL = /http:\/\/127\.0\.0\.1:\d+\/hook\b/;
function post(port, route) {
  return `curl -sS -m 2 -X POST -H 'content-type: application/json' --data-binary @- http://127.0.0.1:${port}/${route}?harness=claude >/dev/null 2>&1; printf ''`;
}
function observe(port, timeoutSeconds) {
  return `curl -sS -m ${timeoutSeconds} -X POST -H 'content-type: application/json' --data-binary @- http://127.0.0.1:${port}/hook?harness=claude 2>/dev/null || OCTO_PORT=${port} '${RESTART_SCRIPT}'; exit 0`;
}
function inboxDeliverCommand(scriptPath) {
  return `input=$(cat); id=\${input%%'"tool_input":'*}; id=\${id#*'"agent_id":"'}; id=\${id%%'"'*}; case "$id" in *@*|*-*) printf '%s' "$input" | node '${scriptPath}' 2>/dev/null;; esac; exit 0`;
}
function hookBlock(port) {
  const hooks = {};
  for (const event of HOOK_EVENTS) {
    const timeout = event === "PermissionRequest" ? PERMISSION_HOOK_TIMEOUT_SECONDS : HOOK_TIMEOUT_SECONDS;
    const command = observe(port, timeout);
    const entry = {
      hooks: [{ type: "command", command, timeout }]
    };
    if (MATCHER_EVENTS.has(event)) entry.matcher = "*";
    hooks[event] = [entry];
  }
  const launcher = {
    matcher: "Agent",
    hooks: [
      {
        type: "command",
        // The launcher defaults OCTO_PORT to 4823, so `setup --port 5000`
        // used to write hooks pointing at 5000 while the launcher started
        // the server on 4823. Carry the port across the language boundary.
        command: `OCTO_PORT=${port} '${LAUNCH_SCRIPT}'`,
        timeout: LAUNCH_HOOK_TIMEOUT_SECONDS
      }
    ]
  };
  const workflowLauncher = { ...launcher, matcher: "Workflow" };
  const taskGate = {
    matcher: "TaskCreate|TaskUpdate",
    hooks: [{ type: "command", command: `'${TASK_GATE_SCRIPT}'`, timeout: HOOK_TIMEOUT_SECONDS }]
  };
  const agentGate = {
    matcher: "Agent",
    hooks: [{ type: "command", command: `'${AGENT_GATE_SCRIPT}'`, timeout: HOOK_TIMEOUT_SECONDS }]
  };
  hooks.PreToolUse = [...hooks.PreToolUse ?? [], launcher, workflowLauncher, taskGate, agentGate];
  const inboxDeliver = {
    hooks: [{ type: "command", command: inboxDeliverCommand(INBOX_DELIVER_SCRIPT), timeout: HOOK_TIMEOUT_SECONDS }],
    matcher: "*"
  };
  hooks.PostToolUse = [...hooks.PostToolUse ?? [], inboxDeliver, { ...launcher }, { ...workflowLauncher }];
  hooks.SessionStart[0].hooks.push({
    type: "command",
    command: `'${HINT_SCRIPT}'`,
    timeout: LAUNCH_HOOK_TIMEOUT_SECONDS
  });
  return {
    hooks,
    statusLine: { type: "command", command: post(port, "statusline"), refreshInterval: 5 },
    subagentStatusLine: { type: "command", command: post(port, "substatus") },
    env: Object.fromEntries(AGENT_ENV_VARS.map((name) => [name, "1"]))
  };
}
function isConsoleEntry(entry) {
  const hooks = entry?.hooks;
  if (!Array.isArray(hooks)) return false;
  return hooks.some(
    (h) => h?.type === "http" && typeof h.url === "string" && CONSOLE_HOOK_URL.test(h.url) || h?.type === "command" && typeof h.command === "string" && (h.command.includes("console-launch.sh") || h.command.includes("task-gate.sh") || h.command.includes("agent-gate.sh") || // The two gates earlier versions wrote, so an upgrade strips them.
    h.command.includes("task-created.sh") || h.command.includes("task-completed.sh") || h.command.includes("inbox-deliver.js") || CONSOLE_HOOK_COMMAND_URL.test(h.command))
  );
}
function isConsoleStatusLine(value, route) {
  const command = value?.command;
  return typeof command === "string" && command.includes(`127.0.0.1:`) && command.includes(`/${route}`);
}
function mergeHookBlock(settings, port) {
  const block = hookBlock(port);
  const existing = settings.hooks ?? {};
  const hooks = {};
  for (const [event, entries2] of Object.entries(existing)) {
    const kept = (Array.isArray(entries2) ? entries2 : []).filter((e) => !isConsoleEntry(e));
    if (kept.length > 0 || !["TaskCreated", "TaskCompleted"].includes(event)) hooks[event] = kept;
  }
  for (const event of HOOK_EVENTS) {
    hooks[event] = [...hooks[event] ?? [], ...block.hooks[event]];
  }
  return {
    ...settings,
    hooks,
    statusLine: keptStatusLine(settings.statusLine, block.statusLine, "statusline"),
    subagentStatusLine: keptStatusLine(settings.subagentStatusLine, block.subagentStatusLine, "substatus"),
    env: { ...settings.env ?? {}, ...block.env }
  };
}
function keptStatusLine(existing, ours2, route) {
  if (existing === void 0 || isConsoleStatusLine(existing, route)) return ours2;
  return existing;
}
function removeHookBlock(settings) {
  const out = { ...settings };
  const existing = settings.hooks;
  if (existing) {
    const hooks = {};
    for (const [event, entries2] of Object.entries(existing)) {
      const kept = (Array.isArray(entries2) ? entries2 : []).filter((e) => !isConsoleEntry(e));
      if (kept.length > 0) hooks[event] = kept;
    }
    if (Object.keys(hooks).length > 0) out.hooks = hooks;
    else delete out.hooks;
  }
  if (isConsoleStatusLine(out.statusLine, "statusline")) delete out.statusLine;
  if (isConsoleStatusLine(out.subagentStatusLine, "substatus")) delete out.subagentStatusLine;
  if (out.subagentPromptCacheTtl === SUBAGENT_PROMPT_CACHE_TTL) delete out.subagentPromptCacheTtl;
  const env = settings.env;
  if (env) {
    const kept = Object.fromEntries(
      Object.entries(env).filter(([key2, value]) => !(AGENT_ENV_VARS.includes(key2) && value === "1"))
    );
    if (Object.keys(kept).length > 0) out.env = kept;
    else delete out.env;
  }
  return out;
}
function checkClaudeVersion(raw) {
  const version = raw ? /(\d+\.\d+\.\d+)/.exec(raw)?.[1] : void 0;
  if (!version) {
    return {
      ok: false,
      message: `could not read \`claude --version\`; the console needs ${PINNED_CLAUDE_VERSION} or newer`
    };
  }
  if (!isOlderBuild(version, PINNED_CLAUDE_VERSION)) {
    return { ok: true, message: `claude ${version} is at or above ${PINNED_CLAUDE_VERSION}` };
  }
  return {
    ok: false,
    message: `claude ${version} is older than ${PINNED_CLAUDE_VERSION}; the control plane writes internal protocols and may be wrong`
  };
}
async function readClaudeVersion() {
  try {
    const { stdout } = await run("claude", ["--version"], { timeout: 5e3 });
    return stdout.trim();
  } catch {
    return null;
  }
}
function envBackup(settings) {
  const env = settings.env ?? {};
  return Object.fromEntries(
    AGENT_ENV_VARS.map((name) => [name, typeof env[name] === "string" ? env[name] : null])
  );
}
function backupPathFor(settingsPath) {
  return path7.join(path7.dirname(settingsPath), BACKUP_FILE);
}
async function runSetup(opts) {
  const block = hookBlock(opts.port);
  const lines = [];
  if (!opts.uninstall) {
    lines.push(`This block goes into ${opts.settingsPath}:`, "", JSON.stringify(block, null, 2), "");
  } else {
    lines.push(
      `This removes the console's hooks and its own status lines from ${opts.settingsPath},`,
      `and puts ${AGENT_ENV_VARS.join(" and ")} back the way you had them.`,
      ""
    );
  }
  let current = {};
  try {
    current = JSON.parse(await fs6.readFile(opts.settingsPath, "utf8"));
  } catch {
    current = {};
  }
  const settingsEnv = current.env;
  if (process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE === "1" || settingsEnv?.CLAUDE_CODE_SUBAGENT_MODEL_FORCE === "1") {
    lines.push(MODEL_FORCE_WARNING, "");
  }
  if (!opts.confirm) {
    lines.push("nothing was written \u2014 re-run with --yes to apply.");
    return lines.join("\n");
  }
  const next = opts.uninstall ? removeHookBlock(current) : mergeHookBlock(current, opts.port);
  await fs6.mkdir(path7.dirname(opts.settingsPath), { recursive: true });
  const backupPath = backupPathFor(opts.settingsPath);
  const saved = await readJsonSafe(backupPath);
  if (opts.uninstall) {
    if (saved?.env) {
      const env = { ...next.env ?? {} };
      for (const [name, value] of Object.entries(saved.env)) {
        if (typeof value === "string") env[name] = value;
      }
      if (Object.keys(env).length > 0) next.env = env;
      else delete next.env;
      lines.push(`put ${AGENT_ENV_VARS.join(" and ")} back the way you had them.`);
    }
    if (typeof saved?.subagentPromptCacheTtl === "string") {
      next.subagentPromptCacheTtl = saved.subagentPromptCacheTtl;
      lines.push("put your prompt-cache TTL back the way you had it.");
    }
    await fs6.rm(backupPath, { force: true });
  } else {
    if (saved === null) {
      await atomicWrite(
        backupPath,
        `${JSON.stringify(
          { env: envBackup(current) },
          null,
          2
        )}
`
      );
    }
    if (current.statusLine && !isConsoleStatusLine(current.statusLine, "statusline")) {
      lines.push("left your own status line alone \u2014 no rate-limit gauge or lead cost readout.");
    }
    lines.push(`${AGENT_ENV_VARS.join(" and ")} are on \u2014 restart Claude Code for the task tools to load.`);
  }
  await atomicWrite(opts.settingsPath, `${JSON.stringify(next, null, 2)}
`);
  lines.push(opts.uninstall ? "removed." : "written.");
  return lines.join("\n");
}

// src/server/setup-cursor.ts
import { promises as fs7 } from "node:fs";
import path8 from "node:path";
var CURSOR_HOOK_EVENTS = [
  "sessionStart",
  "sessionEnd",
  "beforeSubmitPrompt",
  "preToolUse",
  "postToolUse",
  "postToolUseFailure",
  "afterAgentResponse",
  "stop"
];
var MARK = "?harness=cursor";
var CURSOR_BACKUP_FILE = "team8-ai.backup.json";
var quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
var ours = (e) => typeof e?.command === "string" && e.command.includes(MARK);
function cursorHookCommand(port, restartScript) {
  return `curl -sS -m 2 -X POST -H 'content-type: application/json' --data-binary @- '127.0.0.1:${port}/hook${MARK}' >/dev/null 2>&1 || OCTO_PORT=${port} ${quote(restartScript)} >/dev/null 2>&1; printf '{}'`;
}
function mergeCursorHooks(file, port, restartScript) {
  const hooks = { ...file.hooks ?? {} };
  for (const event of CURSOR_HOOK_EVENTS) {
    const theirs = (Array.isArray(hooks[event]) ? hooks[event] : []).filter((e) => !ours(e));
    hooks[event] = [...theirs, { command: cursorHookCommand(port, restartScript), timeout: 5 }];
  }
  return { ...file, version: file.version ?? 1, hooks };
}
function removeCursorHooks(file) {
  const hooks = {};
  for (const [event, entries2] of Object.entries(file.hooks ?? {})) {
    const left = Array.isArray(entries2) ? entries2.filter((e) => !ours(e)) : entries2;
    if (!Array.isArray(left) || left.length > 0) hooks[event] = left;
  }
  return { ...file, hooks };
}
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function holdsOurs(file) {
  return Object.values(file.hooks ?? {}).some((entries2) => Array.isArray(entries2) && entries2.some(ours));
}
function linkEntries(file) {
  return Object.entries(file.hooks ?? {}).flatMap(
    ([event, entries2]) => Array.isArray(entries2) ? entries2.flatMap((e) => !ours(e) && typeof e?.command === "string" && e.command.includes("://") ? [`  ${event}: ${e.command}`] : []) : []
  );
}
function linkWarning(file, hooksPath) {
  const found = linkEntries(file);
  if (found.length === 0) return [];
  return [
    `Cursor ignores this whole file, team8-ai's entries included, while any command in it holds "://". These are not team8-ai's, so they stay as they are; change them in ${hooksPath} for any hook in it to run:`,
    ...found,
    ""
  ];
}
async function runCursorSetup(opts) {
  if (!opts.uninstall && !await opts.hasCli()) {
    return "cursor-agent is not on your PATH: install Cursor\u2019s CLI first. Nothing was written.";
  }
  let text;
  try {
    text = await fs7.readFile(opts.hooksPath, "utf8");
  } catch {
    text = void 0;
  }
  let current = {};
  if (text !== void 0) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return `${opts.hooksPath} is not valid JSON; fix it first. Nothing was written.`;
    }
    if (!isObject(parsed) || parsed.hooks !== void 0 && !isObject(parsed.hooks)) {
      return `${opts.hooksPath} is not a hooks file (an object whose "hooks" is an object); fix it first. Nothing was written.`;
    }
    current = parsed;
  }
  if (opts.uninstall && !holdsOurs(current)) {
    return `${text === void 0 ? `There is no ${opts.hooksPath}` : `${opts.hooksPath} holds none of team8-ai's entries`}; nothing was written.`;
  }
  const next = opts.uninstall ? removeCursorHooks(current) : mergeCursorHooks(current, opts.port, opts.restartScript);
  const lines = opts.uninstall ? [`This removes team8-ai's entries (commands holding ${MARK}) from ${opts.hooksPath}; every other entry stays.`, ""] : [
    `These entries go into ${opts.hooksPath}, beside the ones already there:`,
    "",
    JSON.stringify(Object.fromEntries(CURSOR_HOOK_EVENTS.map((e) => [e, [{ command: cursorHookCommand(opts.port, opts.restartScript), timeout: 5 }]])), null, 2),
    ""
  ];
  lines.push(...linkWarning(next, opts.hooksPath));
  if (!opts.confirm) {
    lines.push("nothing was written \u2014 re-run with --yes to apply.");
    return lines.join("\n");
  }
  const dir = path8.dirname(opts.hooksPath);
  const backup = path8.join(dir, CURSOR_BACKUP_FILE);
  await fs7.mkdir(dir, { recursive: true });
  const keepBackup = holdsOurs(current) && await fs7.access(backup).then(() => true, () => false);
  if (text !== void 0 && !keepBackup) await atomicWrite(backup, text);
  await atomicWrite(opts.hooksPath, `${JSON.stringify(next, null, 2)}
`);
  const backedUp = text === void 0 ? "" : keepBackup ? ` The copy from before team8-ai was installed stays in ${CURSOR_BACKUP_FILE} beside it.` : ` A copy of the file as it was is in ${CURSOR_BACKUP_FILE} beside it.`;
  lines.push(`${opts.uninstall ? "removed." : "written."}${backedUp}`);
  return lines.join("\n");
}

// src/server/console-cmd.ts
async function runConsole(opts) {
  const url = `http://127.0.0.1:${opts.port}/`;
  const log = opts.log ?? ((l) => console.log(l));
  if (!await opts.isUp()) {
    opts.start();
    const until = Date.now() + (opts.waitMs ?? 15e3);
    while (!await opts.isUp()) {
      if (Date.now() > until) {
        log(`the console did not start on port ${opts.port}; see ${opts.logPath}`);
        return 1;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  opts.open(url);
  log(url);
  return 0;
}

// src/server/measure/cli.ts
import { execFile as execFile4 } from "node:child_process";
import { promisify as promisify3 } from "node:util";

// src/server/measure/load.ts
import { promises as fs8 } from "node:fs";
import path9 from "node:path";

// src/server/measure/classify.ts
var BASH_RULES = [
  ["expensive check", /npm run package|electron-builder|codesign|lsregister|hdiutil|notarytool|xcodebuild\s+(archive|-exportArchive)|docker build|pkgbuild|productbuild/],
  ["build", /electron-vite build|vite build|esbuild|webpack|npm run build\b|cargo build|go build|tsc -b\b|xcodebuild\b/],
  ["app launch", /remote-debugging|screencapture|osascript|open -[an]\b|\.app\/Contents\/MacOS\/|playwright|puppeteer|npx electron\b/],
  ["tests", /vitest|\bjest\b|pytest|mocha|npm (run )?test\b|go test|cargo test/],
  ["typecheck", /typecheck|tsc --noEmit|\bmypy\b|pyright/],
  ["sleep/poll", /(^|[;&|(\s])sleep \d|\buntil\b.*\bsleep\b|\bwhile\b.*\bsleep\b/],
  ["git/gh", /^\s*(cd [^;&]+(&&|;)\s*)?(\w+=\S+\s+)*(git|gh)\b/],
  ["files", /^\s*(cd [^;&]+(&&|;)\s*)?(cat|sed|grep|rg|find|ls|head|tail|wc|awk|jq|diff|stat|du|tree|sort|uniq|cut|echo|printf)\b/]
];
var TOOL_CATEGORY = {
  Read: "files",
  Edit: "files",
  Write: "files",
  MultiEdit: "files",
  NotebookEdit: "files",
  Grep: "files",
  Glob: "files",
  TaskGet: "task tools",
  TaskUpdate: "task tools",
  TaskList: "task tools",
  TaskCreate: "task tools",
  TodoWrite: "task tools",
  SendMessage: "messaging",
  Monitor: "sleep/poll",
  BashOutput: "sleep/poll",
  TaskOutput: "sleep/poll",
  KillShell: "sleep/poll",
  TaskStop: "sleep/poll",
  Agent: "subagent",
  Task: "subagent"
};
function classifyTool(name, input) {
  if (name !== "Bash") return TOOL_CATEGORY[name] ?? "other";
  const command = input?.command;
  if (typeof command !== "string") return "other";
  for (const [category, rule] of BASH_RULES) if (rule.test(command)) return category;
  return "other";
}

// src/server/measure/trace.ts
var BACKGROUND_ID = /running in background with ID: (\w+)/;
var BACKGROUND_POLL = /tasks\/(\w+)\.output/;
var CREATED_TASK = /Task #(\d+) created/;
var NOT_A_MESSAGE = /^<(system-reminder|local-command|command-)/;
var str3 = (v) => typeof v === "string" ? v : void 0;
function textOf2(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => b?.type === "text" ? b.text ?? "" : b?.type === "tool_result" ? textOf2(b.content) : "").join("\n");
}
function readTrace(name, role, lines) {
  const records = lines.map(parseLine).filter((r) => r !== null);
  const trace = { name, role, firstAt: Infinity, lastAt: -Infinity, calls: [], tools: [], incoming: [], sends: [], taskEvents: [], costUsd: 0 };
  const callsById = /* @__PURE__ */ new Map();
  const tools = /* @__PURE__ */ new Map();
  const background = /* @__PURE__ */ new Map();
  const creates = /* @__PURE__ */ new Set();
  let lastUserAt = -Infinity;
  records.forEach((r, i) => {
    const at = r.timestamp ? Date.parse(r.timestamp) : NaN;
    if (Number.isNaN(at)) return;
    trace.firstAt = Math.min(trace.firstAt, at);
    trace.lastAt = Math.max(trace.lastAt, at);
    if (r.type === "attachment") {
      const a = r.attachment;
      if (a?.type !== "hook_additional_context") return;
      for (const text2 of Array.isArray(a.content) ? a.content : [a.content]) {
        if (typeof text2 !== "string") continue;
        for (const f of parseTeammateFrames(text2, at, name)) {
          trace.incoming.push({ at, kind: f.protocol?.type === "idle_notification" ? "idle" : "message", from: f.from, text: f.text });
        }
      }
      return;
    }
    if (r.type === "assistant") {
      const m = r.message ?? {};
      if (m.model === "<synthetic>") return;
      const id = m.id ?? r.requestId ?? `line:${i}`;
      let call = callsById.get(id);
      if (!call) {
        const previous = trace.calls[trace.calls.length - 1];
        const requestedAt = Math.max(lastUserAt, previous?.lastAt ?? -Infinity);
        call = { id, model: m.model ?? "unknown", effort: r.effort, requestedAt: Number.isFinite(requestedAt) ? requestedAt : at, firstAt: at, lastAt: at, outputTokens: 0, toolIds: [] };
        callsById.set(id, call);
        trace.calls.push(call);
      }
      call.lastAt = Math.max(call.lastAt, at);
      call.outputTokens = Math.max(call.outputTokens, m.usage?.output_tokens ?? 0);
      if (m.stop_reason) call.stopReason = m.stop_reason;
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b?.type !== "tool_use" || !b.id || !b.name) continue;
        const input = b.input ?? {};
        const command = str3(input.command);
        const polled = command ? BACKGROUND_POLL.exec(command)?.[1] : void 0;
        const category = polled && background.get(polled) || classifyTool(b.name, input);
        tools.set(b.id, { id: b.id, name: b.name, category, command, startAt: at, endAt: at, unfinished: true });
        call.toolIds.push(b.id);
        if (b.name === "SendMessage" && typeof input.to === "string") {
          trace.sends.push({ at, from: name, to: input.to, text: typeof input.message === "string" ? input.message : JSON.stringify(input.message ?? "") });
        }
        if (b.name === "TaskUpdate" && input.taskId != null) {
          trace.taskEvents.push({
            at,
            by: name,
            taskId: String(input.taskId),
            status: str3(input.status),
            owner: str3(input.owner),
            addBlockedBy: Array.isArray(input.addBlockedBy) ? input.addBlockedBy.map(String) : void 0
          });
        }
        if (b.name === "TaskCreate") creates.add(b.id);
      }
      return;
    }
    if (r.type !== "user") return;
    lastUserAt = at;
    const content = r.message?.content;
    const results = (Array.isArray(content) ? content : []).filter((b) => b?.type === "tool_result");
    for (const b of results) {
      const span = b.tool_use_id ? tools.get(b.tool_use_id) : void 0;
      if (!span || !span.unfinished) continue;
      span.endAt = at;
      span.unfinished = false;
      const output = textOf2(b.content);
      const backgroundId = BACKGROUND_ID.exec(output)?.[1];
      if (backgroundId) background.set(backgroundId, span.category);
      if (creates.delete(span.id)) {
        const taskId = CREATED_TASK.exec(output)?.[1];
        if (taskId) trace.taskEvents.push({ at, by: name, taskId, status: "pending" });
      }
    }
    if (results.length || r.isMeta) return;
    const text = textOf2(content);
    if (!text.trim() || NOT_A_MESSAGE.test(text.trim())) return;
    const frames = parseTeammateFrames(text, at, name);
    if (frames.length) {
      for (const f of frames) trace.incoming.push({ at, kind: f.protocol?.type === "idle_notification" ? "idle" : "message", from: f.from, text: f.text });
    } else {
      trace.incoming.push({ at, kind: text.includes("<task-notification") ? "task-notification" : "user", text });
    }
  });
  trace.tools = [...tools.values()];
  trace.costUsd = totalCost(usageRecordsOf(records));
  if (!Number.isFinite(trace.firstAt)) trace.firstAt = trace.lastAt = 0;
  return trace;
}

// src/server/measure/load.ts
var SUBAGENT_FILE = /^agent-a(.+)-[0-9a-f]{16}\.jsonl$/;
var roleOf2 = (type) => /executor/.test(type) ? "executor" : /reviewer/.test(type) ? "reviewer" : "other";
function rolesFromLead(lines) {
  const roles = /* @__PURE__ */ new Map();
  for (const line of lines) {
    const r = parseLine(line);
    const content = r?.type === "assistant" ? r.message?.content : void 0;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b?.type !== "tool_use" || b.name !== "Agent" || typeof b.input?.name !== "string") continue;
      roles.set(b.input.name, roleOf2(typeof b.input.subagent_type === "string" ? b.input.subagent_type : ""));
    }
  }
  return roles;
}
async function readLines(file) {
  return (await fs8.readFile(file, "utf8")).split("\n");
}
async function firstTimestamp(file) {
  for (const line of await readLines(file)) {
    const at = Date.parse(parseLine(line)?.timestamp ?? "");
    if (!Number.isNaN(at)) return at;
  }
  return Infinity;
}
async function findSession(claudeHome, sessionId) {
  const projects = path9.join(claudeHome, "projects");
  let dirs;
  try {
    dirs = await fs8.readdir(projects);
  } catch {
    return null;
  }
  for (const dir of dirs) {
    const lead = path9.join(projects, dir, `${sessionId}.jsonl`);
    try {
      await fs8.access(lead);
    } catch {
      continue;
    }
    const roles = rolesFromLead(await readLines(lead));
    const subdir = path9.join(projects, dir, sessionId, "subagents");
    let files = [];
    try {
      files = (await fs8.readdir(subdir)).filter((f) => f.endsWith(".jsonl")).sort();
    } catch {
    }
    const firstAt = /* @__PURE__ */ new Map();
    for (const file of files) firstAt.set(file, await firstTimestamp(path9.join(subdir, file)));
    files.sort((a, b) => firstAt.get(a) - firstAt.get(b) || 0);
    const seen = /* @__PURE__ */ new Map();
    const agents = [];
    for (const file of files) {
      let name = SUBAGENT_FILE.exec(file)?.[1] ?? file.replace(/\.jsonl$/, "");
      let agentType = "";
      try {
        const meta = JSON.parse(await fs8.readFile(path9.join(subdir, file.replace(/\.jsonl$/, ".meta.json")), "utf8"));
        if (typeof meta.name === "string") name = meta.name;
        if (typeof meta.agentType === "string") agentType = meta.agentType;
      } catch {
      }
      const role = roles.get(name) ?? roleOf2(agentType);
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      agents.push({ name: n > 1 ? `${name}#${n}` : name, role, path: path9.join(subdir, file) });
    }
    return { sessionId, lead, agents };
  }
  return null;
}
async function withoutCopiedHistory(lead, lines) {
  const ids = lines.map((l) => parseLine(l)?.uuid);
  const uuids = ids.filter((u) => !!u);
  if (!uuids.length) return lines;
  const dir = path9.dirname(lead);
  const copied = /* @__PURE__ */ new Set();
  for (const file of await fs8.readdir(dir)) {
    const sibling = path9.join(dir, file);
    if (!file.endsWith(".jsonl") || sibling === lead) continue;
    const bytes = await fs8.readFile(sibling);
    if (!bytes.includes(uuids[0])) continue;
    const theirs = new Set(bytes.toString("utf8").split("\n").map((l) => parseLine(l)?.uuid));
    const own = uuids.findIndex((u) => !theirs.has(u));
    if (own <= 0 || uuids.slice(own).some((u) => theirs.has(u))) continue;
    for (const u of uuids.slice(0, own)) copied.add(u);
  }
  return lines.filter((_, i) => !copied.has(ids[i] ?? ""));
}
async function loadTraces(files) {
  const traces = [readTrace("team-lead", "lead", await withoutCopiedHistory(files.lead, await readLines(files.lead)))];
  for (const a of files.agents) traces.push(readTrace(a.name, a.role, await readLines(a.path)));
  return traces;
}

// src/server/measure/lag.ts
var LEAD_ALIASES = /* @__PURE__ */ new Set(["team-lead", "lead", "main"]);
var bare = (n) => n.replace(/#\d+$/, "");
var key = (text) => text.replace(/\W+/g, "").slice(0, 40);
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
function messageLags(traces) {
  const lags = [];
  const consumed = /* @__PURE__ */ new Set();
  for (const t of traces) {
    for (const send of t.sends) {
      const to = LEAD_ALIASES.has(send.to) ? "team-lead" : send.to;
      const from = bare(send.from);
      const want = key(send.text);
      let seen;
      for (const candidate of traces) {
        if (bare(candidate.name) !== to) continue;
        const match = candidate.incoming.find((m) => !consumed.has(m) && m.from === from && m.at >= send.at - 2e3 && key(m.text) === want);
        if (match && (!seen || match.at < seen.at)) seen = match;
      }
      if (seen) consumed.add(seen);
      lags.push({ from, to, sentAt: send.at, seenAt: seen?.at, lagMs: seen ? Math.max(0, seen.at - send.at) : void 0, text: send.text });
    }
  }
  return lags;
}
function summarizeLags(lags) {
  const ms = lags.flatMap((l) => l.lagMs === void 0 ? [] : [l.lagMs]).sort((a, b) => a - b);
  return {
    sent: lags.length,
    delivered: ms.length,
    medianMs: percentile(ms, 0.5),
    p90Ms: percentile(ms, 0.9),
    maxMs: ms[ms.length - 1] ?? 0,
    over5Min: ms.filter((m) => m > 3e5).length
  };
}

// src/server/measure/sweep.ts
function lastEndedBy(callsByEnd, t) {
  let found;
  for (const c of callsByEnd) {
    if (c.lastAt > t) break;
    found = c;
  }
  return found;
}
function attribute(trace, sleeps, window) {
  const from = Math.max(trace.firstAt, window?.startAt ?? -Infinity);
  const to = Math.min(trace.lastAt, window?.endAt ?? Infinity);
  const calls = trace.calls.filter((c) => c.lastAt >= c.requestedAt);
  const spans = [
    ...sleeps.map((s) => ({ startAt: s.startAt, endAt: s.endAt, owner: "asleep" })),
    ...calls.map((c) => ({ startAt: c.requestedAt, endAt: c.lastAt, owner: "model" })),
    ...trace.tools.filter((t) => t.endAt > t.startAt).map((t) => ({ startAt: t.startAt, endAt: t.endAt, owner: t.category }))
  ].filter((s) => s.endAt > from && s.startAt < to);
  const bounds = [.../* @__PURE__ */ new Set([from, to, ...spans.flatMap((s) => [s.startAt, s.endAt])])].filter((b) => b >= from && b <= to).sort((a, b) => a - b);
  const callsByEnd = [...calls].sort((a, b) => a.lastAt - b.lastAt);
  const byOwner = {};
  const segments = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    const s = bounds[k];
    const e = bounds[k + 1];
    const live = spans.filter((x) => x.startAt <= s && x.endAt > s);
    let owner;
    if (live.some((x) => x.owner === "asleep")) owner = "asleep";
    else if (live.some((x) => x.owner === "model")) owner = "model";
    else if (live.length) owner = live.reduce((a, b) => b.startAt < a.startAt || b.startAt === a.startAt && b.endAt < a.endAt ? b : a).owner;
    else {
      const last = lastEndedBy(callsByEnd, s);
      owner = !last || last.stopReason === "end_turn" || last.toolIds.length === 0 ? "idle" : "gap";
    }
    byOwner[owner] = (byOwner[owner] ?? 0) + (e - s);
    const previous = segments[segments.length - 1];
    if (previous && previous.owner === owner && previous.endAt === s) previous.endAt = e;
    else segments.push({ startAt: s, endAt: e, owner });
  }
  return { byOwner, segments };
}

// src/server/measure/tasks.ts
var TRACK_CLEAR = /track is clear|track's clear/i;
function reviewTails(traces) {
  const tails = [];
  for (const lead of traces.filter((t) => t.role === "lead")) {
    for (const send of lead.sends) {
      if (!TRACK_CLEAR.test(send.text)) continue;
      const executor = bare(send.to);
      const completed = traces.filter((t) => bare(t.name) === executor).flatMap((t) => t.taskEvents).filter((e) => e.status === "completed" && e.at <= send.at).map((e) => e.at);
      if (!completed.length) continue;
      const lastCompletedAt = Math.max(...completed);
      tails.push({ executor, lastCompletedAt, clearedAt: send.at, tailMs: send.at - lastCompletedAt });
    }
  }
  return tails;
}
function currentGeneration(gens, t) {
  let found;
  for (const g of gens ?? []) {
    if (g.createdAt > t) break;
    found = g;
  }
  return found;
}
function idleWithWork(traces, attributions) {
  const generations = /* @__PURE__ */ new Map();
  for (const e of traces.flatMap((t) => t.taskEvents).sort((a, b) => a.at - b.at)) {
    if (e.status === "pending") {
      const gens = generations.get(e.taskId) ?? [];
      gens.push({ createdAt: e.at, blockers: [] });
      generations.set(e.taskId, gens);
    }
    if (e.addBlockedBy) currentGeneration(generations.get(e.taskId), e.at)?.blockers.push(...e.addBlockedBy);
    if (e.status === "completed") {
      const gen = currentGeneration(generations.get(e.taskId), e.at);
      if (gen && gen.completedAt === void 0) gen.completedAt = e.at;
    }
  }
  const readyAt = (taskId, t, claimedAt) => {
    const gen = currentGeneration(generations.get(taskId), t);
    if (!gen || gen !== currentGeneration(generations.get(taskId), claimedAt)) return false;
    return gen.blockers.every((b) => {
      const blockerGen = currentGeneration(generations.get(b), t);
      return blockerGen?.completedAt !== void 0 && blockerGen.completedAt <= t;
    });
  };
  const out = [];
  for (const trace of traces.filter((t) => t.role === "executor")) {
    const idle = (attributions.get(trace.name)?.segments ?? []).filter((s) => s.owner === "idle");
    const counted = /* @__PURE__ */ new Set();
    for (const claim of trace.taskEvents.filter((e) => e.status === "in_progress")) {
      const before = idle.filter((s) => s.endAt <= claim.at).pop();
      if (!before || counted.has(before) || !readyAt(claim.taskId, before.startAt, claim.at)) continue;
      counted.add(before);
      out.push({ executor: trace.name, taskId: claim.taskId, idleFrom: before.startAt, idleTo: before.endAt, claimedAt: claim.at, ms: before.endAt - before.startAt });
    }
  }
  return out;
}

// src/server/measure/report.ts
var overlaps = (a, b) => a.startAt < b.endAt && b.startAt < a.endAt;
var mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function buildReport(sessionId, traces, sleeps, since) {
  const from = since ?? -Infinity;
  const window = since === void 0 ? void 0 : { startAt: since, endAt: Infinity };
  const live = traces.filter((t) => t.lastAt >= from);
  const attributions = new Map(live.map((t) => [t.name, attribute(t, sleeps, window)]));
  const agents = live.map((t) => {
    const firstAt = Math.max(t.firstAt, from);
    return {
      name: t.name,
      role: t.role,
      firstAt,
      lastAt: t.lastAt,
      wallMs: t.lastAt - firstAt,
      byOwner: attributions.get(t.name).byOwner,
      calls: t.calls.filter((c) => c.requestedAt >= from).length,
      costUsd: t.costUsd
      // the whole transcript: usage isn't kept per call
    };
  });
  const groups = /* @__PURE__ */ new Map();
  for (const c of live.flatMap((t) => t.calls)) {
    if (c.requestedAt < from || c.lastAt < c.requestedAt || sleeps.some((s) => overlaps(s, { startAt: c.requestedAt, endAt: c.lastAt }))) continue;
    const effort = c.effort ?? "unknown";
    const group = groups.get(`${c.model}|${effort}`) ?? { model: c.model, effort, ms: [], out: [] };
    group.ms.push(c.lastAt - c.requestedAt);
    group.out.push(c.outputTokens);
    groups.set(`${c.model}|${effort}`, group);
  }
  const efforts = [...groups.values()].map((g) => {
    const ms = [...g.ms].sort((a, b) => a - b);
    return { model: g.model, effort: g.effort, calls: ms.length, medianMs: percentile(ms, 0.5), p90Ms: percentile(ms, 0.9), meanMs: mean(ms), meanOutputTokens: mean(g.out) };
  }).sort((a, b) => b.calls - a.calls);
  const lags = messageLags(live).filter((l) => l.sentAt >= from);
  const span = { startAt: Math.min(...agents.map((a) => a.firstAt)), endAt: Math.max(...agents.map((a) => a.lastAt)) };
  return {
    sessionId,
    since,
    agents,
    efforts,
    lags: summarizeLags(lags),
    slowestLags: lags.filter((l) => l.lagMs !== void 0).sort((a, b) => b.lagMs - a.lagMs).slice(0, 5),
    tails: reviewTails(live).filter((t) => t.clearedAt >= from),
    idleWithWork: idleWithWork(live, attributions).filter((x) => x.claimedAt >= from),
    asleepMs: sleeps.reduce((sum, s) => sum + Math.max(0, Math.min(s.endAt, span.endAt) - Math.max(s.startAt, span.startAt)), 0)
  };
}
var min = (ms) => (ms / 6e4).toFixed(1);
var sec = (ms) => (ms / 1e3).toFixed(1);
var clock = (t) => new Date(t).toTimeString().slice(0, 5);
var NOT_TOOLS = /* @__PURE__ */ new Set(["model", "idle", "gap", "asleep"]);
var IDLE_ROW_MIN_MS = 6e4;
function renderMarkdown(r) {
  const out = [`# team8-ai measure: session ${r.sessionId}`, ""];
  if (r.since !== void 0) out.push(`Since ${new Date(r.since).toISOString()}.`, "");
  out.push(
    "## Agents",
    "",
    "Minutes. Each moment has one owner: asleep, model, a tool category, idle (the turn had ended) or gap. Cost covers each agent's whole transcript.",
    "",
    "| Agent | Role | Wall | Model | Top tools | Idle | Asleep | Calls | Cost |",
    "|---|---|---|---|---|---|---|---|---|"
  );
  for (const a of r.agents) {
    const tools = Object.entries(a.byOwner).filter(([owner]) => !NOT_TOOLS.has(owner)).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).slice(0, 3).map(([owner, ms]) => `${owner} ${min(ms ?? 0)}`).join(", ");
    out.push(`| ${a.name} | ${a.role} | ${min(a.wallMs)} | ${min(a.byOwner.model ?? 0)} | ${tools || "-"} | ${min(a.byOwner.idle ?? 0)} | ${min(a.byOwner.asleep ?? 0)} | ${a.calls} | $${a.costUsd.toFixed(2)} |`);
  }
  out.push("", "## Model time per call", "", "| Model | Effort | Calls | Median s | p90 s | Mean s | Mean output tokens |", "|---|---|---|---|---|---|---|");
  for (const e of r.efforts) out.push(`| ${e.model} | ${e.effort} | ${e.calls} | ${sec(e.medianMs)} | ${sec(e.p90Ms)} | ${sec(e.meanMs)} | ${Math.round(e.meanOutputTokens)} |`);
  const l = r.lags;
  out.push("", "## Message lag", "", `${l.delivered} of ${l.sent} messages delivered. Median ${min(l.medianMs)} min, p90 ${min(l.p90Ms)}, max ${min(l.maxMs)}; ${l.over5Min} over 5 min.`);
  if (r.slowestLags.length) {
    out.push("", "| From | To | Sent | Seen | Minutes |", "|---|---|---|---|---|");
    for (const x of r.slowestLags) out.push(`| ${x.from} | ${x.to} | ${clock(x.sentAt)} | ${clock(x.seenAt)} | ${min(x.lagMs)} |`);
  }
  out.push("", "## Review tails", "");
  if (r.tails.length) {
    out.push("| Executor | Last task done | Track clear | Minutes |", "|---|---|---|---|");
    for (const t of r.tails) out.push(`| ${t.executor} | ${clock(t.lastCompletedAt)} | ${clock(t.clearedAt)} | ${min(t.tailMs)} |`);
  } else out.push("None.");
  out.push("", "## Idle with work waiting", "");
  const long = r.idleWithWork.filter((x) => x.ms >= IDLE_ROW_MIN_MS);
  const short = r.idleWithWork.filter((x) => x.ms < IDLE_ROW_MIN_MS);
  if (long.length) {
    out.push("| Executor | Task | Idle from | Claimed | Minutes |", "|---|---|---|---|---|");
    for (const x of long) out.push(`| ${x.executor} | #${x.taskId} | ${clock(x.idleFrom)} | ${clock(x.claimedAt)} | ${min(x.ms)} |`);
  }
  if (short.length) out.push(`and ${short.length} shorter stretch${short.length === 1 ? "" : "es"} (total ${min(short.reduce((sum, x) => sum + x.ms, 0))} min).`);
  if (!long.length && !short.length) out.push("None.");
  out.push("", `Mac asleep: ${min(r.asleepMs)} min.`);
  return out.join("\n");
}

// src/server/measure/sleep.ts
var EVENT = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2}) (?:Sleep\s+Entering Sleep|(?:Dark)?Wake\s+(?:Dark)?Wake from)/;
function parsePmsetLog(text) {
  const out = [];
  let asleepAt;
  for (const line of text.split("\n")) {
    const m = EVENT.exec(line);
    if (!m) continue;
    const at = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
    if (line.includes("Entering Sleep")) asleepAt ??= at;
    else if (asleepAt !== void 0) {
      out.push({ startAt: asleepAt, endAt: at });
      asleepAt = void 0;
    }
  }
  return out;
}

// src/server/measure/cli.ts
async function macSleeps() {
  if (process.platform !== "darwin") return [];
  try {
    const { stdout } = await promisify3(execFile4)("pmset", ["-g", "log"], { maxBuffer: 64 * 1024 * 1024 });
    return parsePmsetLog(stdout);
  } catch {
    return [];
  }
}
async function runMeasure(opts, out) {
  const since = opts.since === void 0 ? void 0 : Date.parse(opts.since);
  if (since !== void 0 && Number.isNaN(since)) {
    out(`--since needs an ISO time, got "${opts.since}"`);
    return 1;
  }
  const files = await findSession(opts.claudeHome, opts.sessionId);
  if (!files) {
    out(`No transcript for session ${opts.sessionId} under ${opts.claudeHome}/projects`);
    return 1;
  }
  const report = buildReport(opts.sessionId, await loadTraces(files), await macSleeps(), since);
  out(opts.json ? JSON.stringify(report, null, 2) : renderMarkdown(report));
  return 0;
}

// src/server/harness/claude/index.ts
import path18 from "node:path";

// src/shared/harness.ts
var HARNESS_IDS = ["claude", "codex", "cursor"];
var CLAUDE_CAPABILITIES = {
  teams: true,
  workflows: true,
  messaging: true,
  approvals: true,
  tasks: true,
  tokenUsage: true,
  cost: true,
  exactTimestamps: true,
  brief: true
};
var CURSOR_CAPABILITIES = {
  teams: false,
  workflows: false,
  messaging: false,
  approvals: false,
  tasks: false,
  tokenUsage: true,
  cost: false,
  exactTimestamps: false,
  brief: false,
  usageNote: "Tokens counted while the console was running"
};
var SEPARATOR = "__";
function sessionKey(harness, id) {
  return harness === "claude" ? id : `${harness}${SEPARATOR}${id}`;
}
function parseSessionKey(key2) {
  const at = key2.indexOf(SEPARATOR);
  const harness = HARNESS_IDS.find((h) => h !== "claude" && h === key2.slice(0, at));
  const id = key2.slice(at + SEPARATOR.length);
  return at > 0 && harness && id !== "" ? { harness, id } : { harness: "claude", id: key2 };
}

// src/server/harness/claude/discovery.ts
import { execFile as execFile5 } from "node:child_process";
import { promises as fs11 } from "node:fs";
import path12 from "node:path";
import { promisify as promisify4 } from "node:util";

// src/shared/session-mode.ts
var RANKED = ["solo", "subagents", "workflow", "teammates"];
function observedModeOf(e) {
  if (e.members >= 2 || e.teammates > 0) return "teammates";
  if (e.workflow) return "workflow";
  return e.subagents > 0 ? "subagents" : "solo";
}
function higherMode(a, b) {
  return b !== void 0 && RANKED.indexOf(b) > RANKED.indexOf(a) ? b : a;
}

// src/server/harness/claude/agent-files.ts
import { promises as fs9 } from "node:fs";
import path10 from "node:path";
var AGENT_FILE = /^(agent-.+?)\.(jsonl|meta\.json)$/;
var verdicts = /* @__PURE__ */ new Map();
async function entriesOf(dir) {
  try {
    return await fs9.readdir(dir);
  } catch {
    return [];
  }
}
async function isTeammate(sidecar) {
  const known = verdicts.get(sidecar);
  if (known !== void 0) return known;
  try {
    const meta = JSON.parse(await fs9.readFile(sidecar, "utf8"));
    const verdict = meta.taskKind === "in_process_teammate";
    verdicts.set(sidecar, verdict);
    return verdict;
  } catch {
    return void 0;
  }
}
async function agentFilesOf(sessionDir) {
  const count = { teammates: 0, subagents: 0 };
  if (!sessionDir) return count;
  const dir = path10.join(sessionDir, "subagents");
  const transcripts = /* @__PURE__ */ new Set();
  const sidecars = /* @__PURE__ */ new Set();
  for (const entry of await entriesOf(dir)) {
    const match = AGENT_FILE.exec(entry);
    if (match) (match[2] === "jsonl" ? transcripts : sidecars).add(match[1]);
  }
  for (const agent of /* @__PURE__ */ new Set([...transcripts, ...sidecars])) {
    const teammate = sidecars.has(agent) && await isTeammate(path10.join(dir, `${agent}.meta.json`));
    if (teammate) count.teammates += 1;
    else if (transcripts.has(agent)) count.subagents += 1;
  }
  return count;
}
async function ranWorkflow(sessionDir) {
  if (!sessionDir) return false;
  const journals = await entriesOf(path10.join(sessionDir, "subagents", "workflows"));
  if (journals.some((e) => e.startsWith("wf_"))) return true;
  const snapshots = await entriesOf(path10.join(sessionDir, "workflows"));
  return snapshots.some((e) => /^wf_.*\.json$/.test(e));
}

// src/server/harness/claude/transcript-meta.ts
import { promises as fs10 } from "node:fs";
import path11 from "node:path";
var transcriptFacts = /* @__PURE__ */ new Map();
function lastRecordField(buf, type, key2) {
  const marker = `"type":"${type}"`;
  for (let at = buf.lastIndexOf(marker); at >= 0; at = at > 0 ? buf.lastIndexOf(marker, at - 1) : -1) {
    const start = buf.lastIndexOf(10, at) + 1;
    const end = buf.indexOf(10, at);
    try {
      const record = JSON.parse(buf.subarray(start, end < 0 ? buf.length : end).toString("utf8"));
      const value = record[key2];
      if (record.type === type && typeof value === "string" && value !== "") return value;
    } catch {
    }
  }
  return void 0;
}
function firstEntrypoint(buf) {
  const marker = '"entrypoint":"';
  const at = buf.indexOf(marker);
  if (at < 0) return void 0;
  const from = at + marker.length;
  const end = buf.indexOf(34, from);
  return end > from ? buf.subarray(from, end).toString("utf8") : void 0;
}
function lastBranch(buf) {
  const marker = '"gitBranch":"';
  const at = buf.lastIndexOf(marker);
  if (at < 0) return void 0;
  const from = at + marker.length;
  const end = buf.indexOf(34, from);
  const branch = end > from ? buf.subarray(from, end).toString("utf8") : void 0;
  return branch === "HEAD" ? null : branch;
}
function lastCwds(buf, slug) {
  const marker = '"cwd":"';
  let last;
  for (let at = buf.lastIndexOf(marker); at >= 0; at = at > 0 ? buf.lastIndexOf(marker, at - 1) : -1) {
    const from = at + marker.length;
    const end = buf.indexOf(34, from);
    if (end <= from) continue;
    const cwd = buf.subarray(from, end).toString("utf8");
    last ??= cwd;
    if (cwd.replace(/[^a-zA-Z0-9]/g, "-") === slug) return { last, filedUnder: cwd };
  }
  return { last };
}
var DECIDED_MODE = /mode: (subagents|teammates|workflow) —/g;
function lastDecidedMode(buf) {
  const marker = "docs/team8-ai/runs/";
  let at = buf.lastIndexOf(marker);
  while (at >= 0) {
    const start = buf.lastIndexOf(10, at) + 1;
    const end = buf.indexOf(10, at);
    const line = buf.subarray(start, end < 0 ? buf.length : end).toString("utf8");
    if (line.includes('"tool_use"')) {
      let found;
      for (const m of line.matchAll(DECIDED_MODE)) found = m[1];
      if (found) return found;
    }
    at = start > 0 ? buf.lastIndexOf(marker, start - 1) : -1;
  }
  return void 0;
}
var PROMPT_LENGTH = 80;
function firstAsk(buf) {
  const marker = '"type":"user"';
  let command;
  let spoke = false;
  for (const line of buf.toString("utf8").split("\n")) {
    if (!line.includes(marker)) continue;
    spoke = true;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type !== "user" || record.isMeta || record.toolUseResult !== void 0) continue;
    const content = record.message?.content;
    const text = Array.isArray(content) ? content.find((b) => b?.type === "text")?.text : content;
    if (typeof text !== "string" || text.trim() === "") continue;
    if (!text.trimStart().startsWith("<")) {
      const flat = text.replace(/\s+/g, " ").trim();
      return { prompt: flat.length > PROMPT_LENGTH ? `${flat.slice(0, PROMPT_LENGTH - 1)}\u2026` : flat, command, spoke };
    }
    command ??= /<command-name>([^<]+)</.exec(text)?.[1].trim();
  }
  return { command, spoke };
}
var TAIL_WINDOW = 256 * 1024;
var HEAD_WINDOW = 64 * 1024;
async function transcriptMeta(file) {
  let size;
  try {
    size = (await fs10.stat(file)).size;
  } catch {
    return {};
  }
  const known = transcriptFacts.get(file);
  const first = !known || known.offset > size;
  let offset = first ? Math.max(0, size - TAIL_WINDOW) : known.offset;
  const facts = first ? {} : { ...known.facts };
  const learnAsk = (buf) => {
    if (facts.prompt) return;
    const ask = firstAsk(buf);
    facts.prompt = ask.prompt;
    facts.command ??= ask.command;
    facts.spoke = facts.spoke || ask.spoke;
  };
  if (size > offset) {
    const handle = await fs10.open(file, "r");
    try {
      if (first && offset > 0) {
        const head = Buffer.alloc(Math.min(HEAD_WINDOW, size));
        await handle.read(head, 0, head.length, 0);
        facts.entrypoint = firstEntrypoint(head);
        learnAsk(head);
        facts.cwd = lastCwds(head, path11.basename(path11.dirname(file))).filedUnder;
      }
      let read2 = Buffer.alloc(size - offset);
      await handle.read(read2, 0, read2.length, offset);
      if (first && offset > 0) {
        const cut = read2.indexOf(10) + 1;
        offset += cut;
        read2 = read2.subarray(cut);
      }
      const whole = read2.subarray(0, read2.lastIndexOf(10) + 1);
      if (first) facts.fromTop = offset === 0;
      if (facts.fromTop) learnAsk(whole);
      facts.spoke = facts.spoke || whole.includes('"type":"user"');
      facts.customTitle = lastRecordField(whole, "custom-title", "customTitle") ?? facts.customTitle;
      facts.aiTitle = lastRecordField(whole, "ai-title", "aiTitle") ?? facts.aiTitle;
      const foundBranch = lastBranch(whole);
      facts.branch = foundBranch === null ? void 0 : foundBranch ?? facts.branch;
      facts.mode = lastDecidedMode(whole) ?? facts.mode;
      const cwds = lastCwds(whole, path11.basename(path11.dirname(file)));
      facts.cwd = cwds.filedUnder ?? facts.cwd;
      facts.lastCwd = cwds.last ?? facts.lastCwd;
      if (first && offset === 0) facts.entrypoint = firstEntrypoint(whole);
      transcriptFacts.set(file, { offset: offset + whole.length, facts });
    } finally {
      await handle.close();
    }
  }
  return {
    title: facts.customTitle ?? facts.aiTitle,
    branch: facts.branch,
    entrypoint: facts.entrypoint,
    mode: facts.mode,
    cwd: facts.cwd,
    lastCwd: facts.lastCwd,
    prompt: facts.prompt,
    command: facts.command,
    spoke: facts.spoke
  };
}

// src/server/harness/claude/discovery.ts
var execFileAsync2 = promisify4(execFile5);
var IDLE_GRACE_MS = 10 * 60 * 1e3;
var SIDECAR_FILE = /^(\d+)\.json$/;
async function readSessions(sessionsRoot) {
  const facts = {
    live: /* @__PURE__ */ new Set(),
    busy: /* @__PURE__ */ new Set(),
    names: /* @__PURE__ */ new Map(),
    cwds: /* @__PURE__ */ new Map(),
    unreadable: /* @__PURE__ */ new Set()
  };
  let entries2;
  try {
    entries2 = await fs11.readdir(sessionsRoot);
  } catch (err) {
    if (err.code !== "ENOENT") facts.folderError = err;
    return facts;
  }
  const unread = [];
  const docs = [];
  for (const entry of entries2) {
    if (!entry.endsWith(".json")) continue;
    const doc = await readJsonSafe(path12.join(sessionsRoot, entry));
    if (doc === null) {
      const pid = SIDECAR_FILE.exec(entry)?.[1];
      if (pid && !await isGone(path12.join(sessionsRoot, entry))) unread.push(Number(pid));
      continue;
    }
    if (typeof doc.sessionId !== "string") continue;
    docs.push({ sessionId: doc.sessionId, pid: doc.pid, name: doc.name, cwd: doc.cwd, status: doc.status });
  }
  const spares = await recycledSpares(
    [...docs.map((d) => d.pid), ...unread].filter((p) => typeof p === "number")
  );
  for (const pid of unread) if (isPidAlive(pid) && !spares.has(pid)) facts.unreadable.add(pid);
  for (const doc of docs) {
    if (typeof doc.pid === "number" && isPidAlive(doc.pid) && !spares.has(doc.pid)) {
      facts.live.add(doc.sessionId);
    }
    if (doc.status !== "idle") facts.busy.add(doc.sessionId);
    if (typeof doc.name === "string" && doc.name !== "") facts.names.set(doc.sessionId, doc.name);
    if (typeof doc.cwd === "string" && doc.cwd !== "") facts.cwds.set(doc.sessionId, doc.cwd);
  }
  return facts;
}
async function isGone(file) {
  try {
    await fs11.stat(file);
    return false;
  } catch (err) {
    return err.code === "ENOENT";
  }
}
async function branchOf(cwd) {
  if (!cwd) return void 0;
  try {
    const head = await fs11.readFile(path12.join(cwd, ".git", "HEAD"), "utf8");
    const ref = /^ref:\s+refs\/heads\/(.+)$/m.exec(head.trim());
    return ref ? ref[1] : void 0;
  } catch {
    return void 0;
  }
}
var GIT_TIMEOUT_MS = 2e3;
async function diffstatOf(cwd) {
  if (!cwd) return void 0;
  try {
    const { stdout } = await execFileAsync2("git", ["diff", "--shortstat", "HEAD"], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 64 * 1024
    });
    return parseShortstat(stdout);
  } catch {
    return void 0;
  }
}
function parseShortstat(out) {
  const added = Number(/(\d+) insertions?\(\+\)/.exec(out)?.[1] ?? 0);
  const removed = Number(/(\d+) deletions?\(-\)/.exec(out)?.[1] ?? 0);
  return added === 0 && removed === 0 ? void 0 : { added, removed };
}
async function lastActivityOf(teamDir, configMtimeMs) {
  let latest = configMtimeMs;
  let entries2;
  try {
    entries2 = await fs11.readdir(path12.join(teamDir, "inboxes"));
  } catch {
    return latest;
  }
  for (const entry of entries2) {
    if (!entry.endsWith(".json")) continue;
    try {
      const st = await fs11.stat(path12.join(teamDir, "inboxes", entry));
      if (st.mtimeMs > latest) latest = st.mtimeMs;
    } catch {
    }
  }
  return latest;
}
async function workflowOf(sessionDir, now) {
  if (!sessionDir) return void 0;
  const runsDir = path12.join(sessionDir, "subagents", "workflows");
  let entries2;
  try {
    entries2 = await fs11.readdir(runsDir);
  } catch {
    return void 0;
  }
  let runId = "";
  let journalMtimeMs = 0;
  for (const entry of entries2) {
    try {
      const st = await fs11.stat(path12.join(runsDir, entry, "journal.jsonl"));
      if (st.mtimeMs > journalMtimeMs) {
        journalMtimeMs = st.mtimeMs;
        runId = entry;
      }
    } catch {
    }
  }
  if (!runId) return void 0;
  const snapshot = path12.join(sessionDir, "workflows", `${runId}.json`);
  let ended = false;
  try {
    ended = (await fs11.stat(snapshot)).isFile();
  } catch {
  }
  const name = ended ? await workflowNameOf(snapshot) : void 0;
  return {
    runId,
    ...name ? { name } : {},
    live: !ended && now - journalMtimeMs < IDLE_GRACE_MS
  };
}
async function workflowNameOf(snapshot) {
  try {
    const raw = JSON.parse(await fs11.readFile(snapshot, "utf8"));
    return typeof raw.workflowName === "string" && raw.workflowName ? raw.workflowName : void 0;
  } catch {
    return void 0;
  }
}
async function entryIn(dir, match) {
  try {
    const entry = (await fs11.readdir(dir)).find(match);
    return entry === void 0 ? null : path12.join(dir, entry);
  } catch {
    return null;
  }
}
async function workflowScriptOf(sessionDir, runId, knownRuns) {
  if (!knownRuns.has(runId)) return null;
  const workflows = path12.join(sessionDir, "workflows");
  const asExecuted = await entryIn(path12.join(workflows, "scripts"), (e) => e.endsWith(`-${runId}.js`));
  if (asExecuted) {
    try {
      return { source: "as-executed", path: asExecuted, script: await fs11.readFile(asExecuted, "utf8") };
    } catch {
    }
  }
  const snapshot = await entryIn(workflows, (e) => e === `${runId}.json`);
  if (!snapshot) return null;
  const raw = await readJsonSafe(snapshot);
  const script = typeof raw?.script === "string" && raw.script ? raw.script : null;
  return script === null ? null : { source: "snapshot", path: snapshot, script };
}
async function teamsOfLiveSessions(projectsRoot, sessions) {
  const teams = /* @__PURE__ */ new Map();
  for (const sessionId of sessions.live) {
    const sessionDir = await sessionProjectDir(projectsRoot, sessionId, sessions.cwds.get(sessionId));
    if (!sessionDir) continue;
    const dir = path12.join(sessionDir, "subagents");
    let entries2;
    try {
      entries2 = await fs11.readdir(dir);
    } catch {
      continue;
    }
    for (const entry of entries2) {
      if (!entry.endsWith(".meta.json")) continue;
      const meta = await readJsonSafe(
        path12.join(dir, entry)
      );
      if (meta?.taskKind !== "in_process_teammate") continue;
      if (typeof meta.teamName === "string" && meta.teamName !== "") {
        teams.set(meta.teamName, sessionId);
      }
    }
  }
  return teams;
}
async function sessionProjectDir(projectsRoot, sessionId, cwd) {
  const isDir = async (dir) => {
    try {
      return (await fs11.stat(dir)).isDirectory();
    } catch {
      return false;
    }
  };
  const isFile = async (file) => {
    try {
      return (await fs11.stat(file)).isFile();
    } catch {
      return false;
    }
  };
  const found = async (slug) => {
    const dir = path12.join(projectsRoot, slug, sessionId);
    if (await isDir(dir)) return dir;
    return await isFile(`${dir}.jsonl`) ? dir : null;
  };
  if (cwd) {
    const hit = await found(cwd.replace(/[^a-zA-Z0-9]/g, "-"));
    if (hit) return hit;
  }
  let slugs;
  try {
    slugs = await fs11.readdir(projectsRoot);
  } catch {
    return null;
  }
  for (const slug of slugs) {
    const hit = await found(slug);
    if (hit) return hit;
  }
  return null;
}
async function forkParentOf(transcript) {
  let head;
  try {
    const fh = await fs11.open(transcript, "r");
    try {
      const buf = Buffer.alloc(65536);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      head = buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await fh.close();
    }
  } catch {
    return void 0;
  }
  try {
    const first = JSON.parse(head.split("\n", 1)[0]);
    const parent = first.forkedFrom?.sessionId;
    return typeof parent === "string" && parent !== "" ? parent : void 0;
  } catch {
    return void 0;
  }
}
async function forkChainOf(projectsRoot, sessionId) {
  const chain = [sessionId];
  if (!projectsRoot) return chain;
  while (chain.length <= 20) {
    const dir = await sessionProjectDir(projectsRoot, chain[chain.length - 1]);
    const parent = dir ? await forkParentOf(`${dir}.jsonl`) : void 0;
    if (!parent || chain.includes(parent)) break;
    chain.push(parent);
  }
  return chain;
}
async function modeOfSession(sessionDir, members = 1) {
  const { teammates, subagents } = await agentFilesOf(sessionDir);
  const workflow = await ranWorkflow(sessionDir);
  return { observedMode: observedModeOf({ members, teammates, workflow, subagents }), subagents };
}
async function seenFrom(team, sessionDir, now) {
  return {
    ...team,
    ...await modeOfSession(sessionDir, team.members),
    plannedMode: sessionDir ? (await transcriptMeta(`${sessionDir}.jsonl`)).mode : void 0,
    workflow: await workflowOf(sessionDir, now)
  };
}
function toSessionRow(team, driver, facts) {
  return {
    id: driver || team.leadSessionId,
    harness: "claude",
    team: team.name,
    title: team.goal ?? team.name,
    members: team.members,
    folder: facts.folder,
    busy: facts.busy,
    current: team.current,
    ...team.branch ? { branch: team.branch } : {},
    observedMode: team.observedMode,
    ...team.plannedMode ? { plannedMode: team.plannedMode } : {},
    ...team.workflow ? { workflow: team.workflow } : {},
    ...team.subagents ? { subagents: team.subagents } : {},
    ...facts.diffstat ? { diffstat: facts.diffstat } : {}
  };
}
async function listLive(teamsRoot2, sessionsRoot, projectsRoot, current) {
  const walk3 = await walkTeams(teamsRoot2, sessionsRoot, current, projectsRoot);
  const { sessions, now, leadSessions, adopted } = walk3;
  const diffstats = /* @__PURE__ */ new Map();
  const diffstatOfCached = async (folder) => {
    if (!diffstats.has(folder)) diffstats.set(folder, await diffstatOf(folder));
    return diffstats.get(folder);
  };
  const rows = [];
  for (const team of walk3.teams) {
    if (!team.leadAlive) continue;
    const driver = leadSessions.get(team.name) ?? team.leadSessionId;
    const folder = team.folder ?? sessions.cwds.get(driver) ?? walk3.needsDiffstat.get(team.name) ?? "";
    const seen = adopted.has(driver) ? await seenFrom(team, await sessionProjectDir(projectsRoot, driver, sessions.cwds.get(driver)), now) : team;
    rows.push(
      toSessionRow(seen, driver, {
        busy: sessions.busy.has(driver),
        folder,
        diffstat: folder ? await diffstatOfCached(folder) : void 0
      })
    );
  }
  const covered = /* @__PURE__ */ new Set([
    ...walk3.teams.map((t) => t.leadSessionId),
    ...walk3.teams.flatMap((t) => leadSessions.get(t.name) ?? []),
    ...adopted
  ]);
  for (const sessionId of sessions.live) {
    if (covered.has(sessionId)) continue;
    const cwd = sessions.cwds.get(sessionId);
    const dir = await sessionProjectDir(projectsRoot, sessionId, cwd);
    if (!dir) continue;
    const transcript = await transcriptMeta(`${dir}.jsonl`);
    if (transcript.entrypoint === "sdk-cli") continue;
    const folder = transcript.lastCwd ?? cwd;
    if (!folder) continue;
    const workflow = await workflowOf(dir, now);
    const { observedMode, subagents } = await modeOfSession(dir);
    const diffstat = await diffstatOfCached(folder);
    const branch = transcript.branch ?? await branchOf(folder);
    rows.push({
      id: sessionId,
      harness: "claude",
      title: sessions.names.get(sessionId) ?? transcript.title ?? `session-${sessionId.slice(0, 8)}`,
      members: 1,
      folder,
      busy: sessions.busy.has(sessionId),
      current: sessionId === current,
      ...branch ? { branch } : {},
      observedMode,
      ...transcript.mode ? { plannedMode: transcript.mode } : {},
      ...workflow ? { workflow } : {},
      ...subagents > 0 ? { subagents } : {},
      ...diffstat ? { diffstat } : {}
    });
  }
  return { rows, walk: walk3 };
}
var TRANSCRIPT_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
async function listPast(projectsRoot, sessionsRoot) {
  const { live, folderError } = await readSessions(sessionsRoot);
  if (folderError !== void 0) throw folderError;
  const entriesOf2 = async (dir) => {
    try {
      return await fs11.readdir(dir);
    } catch {
      return [];
    }
  };
  const rows = [];
  for (const slug of await entriesOf2(projectsRoot)) {
    for (const entry of await entriesOf2(path12.join(projectsRoot, slug))) {
      const id = TRANSCRIPT_FILE.exec(entry)?.[1];
      if (!id || live.has(id)) continue;
      const file = path12.join(projectsRoot, slug, entry);
      try {
        const st = await fs11.stat(file);
        if (!st.isFile()) continue;
        const meta = await transcriptMeta(file);
        const folder = meta.lastCwd ?? meta.cwd;
        if (meta.entrypoint === "sdk-cli" || !meta.spoke || !folder) continue;
        const { observedMode, subagents } = await modeOfSession(path12.join(projectsRoot, slug, id));
        rows.push({
          id,
          harness: "claude",
          title: meta.title ?? meta.prompt ?? meta.command ?? `session-${id.slice(0, 8)}`,
          folder,
          resumeFrom: meta.cwd ?? folder,
          endedAt: st.mtimeMs,
          ...meta.branch ? { branch: meta.branch } : {},
          observedMode,
          ...meta.mode ? { plannedMode: meta.mode } : {},
          ...subagents > 0 ? { subagents } : {}
        });
      } catch (err) {
        logError(`list ${id}`, err);
      }
    }
  }
  return rows.sort((a, b) => b.endedAt - a.endedAt);
}
async function walkTeams(teamsRoot2, sessionsRoot, current, projectsRoot) {
  let entries2 = [];
  try {
    entries2 = await fs11.readdir(teamsRoot2);
  } catch {
  }
  const sessions = await readSessions(sessionsRoot);
  const liveTeams = projectsRoot ? await teamsOfLiveSessions(projectsRoot, sessions) : /* @__PURE__ */ new Map();
  const liveCwds = new Set(
    [...sessions.live].map((id) => sessions.cwds.get(id)).filter((c) => Boolean(c))
  );
  const now = Date.now();
  const teams = [];
  const leadCwds = /* @__PURE__ */ new Map();
  const leadSessions = /* @__PURE__ */ new Map();
  const needsDiffstat = /* @__PURE__ */ new Map();
  for (const name of entries2) {
    const teamDir = path12.join(teamsRoot2, name);
    let configMtimeMs;
    try {
      const st = await fs11.stat(path12.join(teamDir, "config.json"));
      if (!st.isFile()) continue;
      configMtimeMs = st.mtimeMs;
    } catch {
      continue;
    }
    const config = await readJsonSafe(path12.join(teamDir, "config.json"));
    if (!config || typeof config.name !== "string" || !Array.isArray(config.members)) continue;
    const leadSessionId = typeof config.leadSessionId === "string" ? config.leadSessionId : "";
    const leadSession = liveTeams.get(name) ?? leadSessionId;
    const leadAlive = liveTeams.has(name) || leadSessionId !== "" && sessions.live.has(leadSessionId);
    const lead = config.members.find((m) => m.agentId === config.leadAgentId) ?? config.members[0];
    const leadCwd = lead?.cwd ?? "";
    if (!leadAlive && !liveCwds.has(leadCwd)) {
      leadSessions.set(name, leadSession);
      teams.push({
        name,
        members: config.members.length,
        createdAt: typeof config.createdAt === "number" ? config.createdAt : 0,
        leadSessionId,
        leadAlive: false,
        lastActivityAt: configMtimeMs,
        // For boot discovery only, never a row: recency off the stat already
        // taken lets `autoTeam` pick a just-written team before its lead's
        // sidecar exists. `listLive` filters on `leadAlive`, which stays false.
        live: now - configMtimeMs < IDLE_GRACE_MS,
        current: false,
        state: "done",
        observedMode: observedModeOf({ members: config.members.length, teammates: 0, workflow: false, subagents: 0 })
      });
      continue;
    }
    const lastActivityAt = await lastActivityOf(teamDir, configMtimeMs);
    leadCwds.set(name, leadCwd);
    leadSessions.set(name, leadSession);
    const leadDir = projectsRoot && leadSession ? await sessionProjectDir(projectsRoot, leadSession, sessions.cwds.get(leadSession) ?? lead?.cwd) : null;
    const workflow = await workflowOf(leadDir, now);
    const { observedMode, subagents } = await modeOfSession(leadDir, config.members.length);
    const state = !leadAlive ? "done" : sessions.busy.has(leadSession) ? "live" : "idle";
    needsDiffstat.set(name, leadCwd);
    const leadTranscript = leadDir ? await transcriptMeta(`${leadDir}.jsonl`) : {};
    teams.push({
      // The DIRECTORY name, not config.name: the ingest gates its own team's
      // config.json on the directory, so a mismatch would make the team
      // unselectable in practice.
      name,
      members: config.members.length,
      createdAt: typeof config.createdAt === "number" ? config.createdAt : 0,
      leadSessionId,
      leadAlive,
      lastActivityAt,
      live: leadAlive || now - lastActivityAt < IDLE_GRACE_MS,
      current: false,
      branch: leadTranscript.branch ?? await branchOf(lead?.cwd),
      // Named after the session actually driving the team. Keyed on
      // config.leadSessionId this was blank for every re-keyed team — the live
      // one showed no name while a four-hour-dead one showed its own.
      goal: sessions.names.get(leadSession) ?? leadTranscript.title,
      state,
      // Where the lead last worked — never members[].cwd, which a re-keyed
      // team leaves naming the folder its stale lead joined from.
      ...leadTranscript.lastCwd ? { folder: leadTranscript.lastCwd } : {},
      observedMode,
      ...leadTranscript.mode ? { plannedMode: leadTranscript.mode } : {},
      ...workflow ? { workflow } : {},
      ...subagents > 0 ? { subagents } : {}
    });
  }
  const drivers = new Map(leadSessions);
  const adopted = adoptByCwd(teams, leadCwds, leadSessions, sessions, now);
  for (const t of teams) {
    t.current = current !== "" && (t.name === current || t.leadSessionId === current || drivers.get(t.name) === current);
  }
  return { sessions, now, teams, leadSessions, drivers, needsDiffstat, adopted };
}
function adoptByCwd(teams, leadCwds, leadSessions, sessions, now) {
  const adopted = /* @__PURE__ */ new Set();
  const byCwd = /* @__PURE__ */ new Map();
  const ambiguous = /* @__PURE__ */ new Set();
  for (const sessionId of sessions.live) {
    const cwd = sessions.cwds.get(sessionId);
    if (!cwd) continue;
    if (byCwd.has(cwd)) ambiguous.add(cwd);
    else byCwd.set(cwd, sessionId);
  }
  for (const cwd of ambiguous) byCwd.delete(cwd);
  if (byCwd.size === 0) return adopted;
  const claimed = new Set(teams.filter((t) => t.leadAlive).map((t) => t.name));
  const driving = new Set([...claimed].map((name) => leadSessions.get(name)));
  for (const [cwd, sessionId] of byCwd) {
    if (driving.has(sessionId)) continue;
    const best = teams.filter(
      (t) => !claimed.has(t.name) && leadCwds.get(t.name) === cwd && // Bounded, and this bound is the whole point. Sharing a working
      // directory is weak evidence — two sessions open on the same repo is
      // ordinary — so without it a live session with no team of its own
      // adopts the most recent LEFTOVER team in that directory and reports
      // it as live. Observed: a session adopting a team last touched 26
      // hours earlier, which then showed as `1 agent live` in the picker.
      // A session genuinely driving a re-keyed team is writing to it, so
      // requiring recent movement keeps the `/branch` case and drops the
      // corpses.
      now - t.lastActivityAt < IDLE_GRACE_MS
    ).sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];
    if (!best) continue;
    claimed.add(best.name);
    adopted.add(sessionId);
    leadSessions.set(best.name, sessionId);
    best.leadAlive = true;
    best.live = true;
    best.state = "live";
    best.goal = sessions.names.get(sessionId) ?? best.goal;
  }
  return adopted;
}

// src/server/harness/claude/files.ts
import { promises as fs13 } from "node:fs";
import path15 from "node:path";

// src/server/watch/tail.ts
import { promises as fs12 } from "node:fs";
import path13 from "node:path";
function emptyTailState() {
  return { inode: 0, offset: 0, partial: "", birthtimeMs: 0 };
}
async function drain(filePath, state) {
  let st;
  try {
    st = await fs12.stat(filePath);
  } catch {
    return { lines: [], state, fromStart: false };
  }
  let next = state;
  if (st.ino !== state.inode || st.size < state.offset || st.birthtimeMs !== state.birthtimeMs) {
    next = { inode: st.ino, offset: 0, partial: "", birthtimeMs: st.birthtimeMs };
  }
  const fromStart = next.offset === 0;
  const mtimeMs = st.mtimeMs;
  const length = st.size - next.offset;
  if (length <= 0) return { lines: [], state: next, fromStart: false, mtimeMs };
  const buf = Buffer.alloc(length);
  let read2 = 0;
  const fh = await fs12.open(filePath, "r");
  try {
    while (read2 < length) {
      const r = await fh.read(buf, read2, length - read2, next.offset + read2);
      if (r.bytesRead === 0) break;
      read2 += r.bytesRead;
    }
  } finally {
    await fh.close();
  }
  const chunk = next.partial + buf.subarray(0, read2).toString("utf8");
  const cut = chunk.lastIndexOf("\n");
  const offset = next.offset + read2;
  if (cut === -1) {
    return {
      lines: [],
      state: { inode: next.inode, offset, partial: chunk, birthtimeMs: next.birthtimeMs },
      fromStart,
      mtimeMs
    };
  }
  const lines = chunk.slice(0, cut).split("\n").filter((l) => l.length > 0);
  return {
    lines,
    state: { inode: next.inode, offset, partial: chunk.slice(cut + 1), birthtimeMs: next.birthtimeMs },
    fromStart,
    mtimeMs
  };
}
function watchAppendOnly(root, onLines, seed) {
  const states = new Map(seed ?? []);
  const queues = /* @__PURE__ */ new Map();
  const queued = /* @__PURE__ */ new Set();
  let closed = false;
  const pump = (file) => {
    const tail = queues.get(file);
    if (tail && queued.has(file)) return tail;
    if (tail) queued.add(file);
    const next = (tail ?? Promise.resolve()).then(async () => {
      queued.delete(file);
      if (closed) return;
      const out = await drain(file, states.get(file) ?? emptyTailState());
      states.set(file, out.state);
      if (out.lines.length > 0) onLines(file, out.lines, out.fromStart, out.mtimeMs);
    }).catch((err) => logError(`tail ${file}`, err));
    queues.set(file, next);
    return next;
  };
  const watcher = watchRoot(root, (filename) => {
    if (!filename.endsWith(".jsonl")) return;
    void pump(path13.join(root, filename));
  });
  const forget = (file) => {
    const next = (queues.get(file) ?? Promise.resolve()).then(() => {
      states.delete(file);
    });
    queues.set(file, next);
    return next;
  };
  return {
    pump,
    forget,
    states: () => new Map(states),
    close() {
      closed = true;
      watcher.close();
    }
  };
}

// src/server/harness/claude/workflow-agents.ts
import path14 from "node:path";
var RUN_ID = /^wf_.+$/;
function workflowAgentClaimOf(file) {
  const agentId = workflowAgentIdOf(path14.basename(file));
  if (!agentId) return null;
  const dir = path14.dirname(file);
  const runId = path14.basename(dir);
  if (!RUN_ID.test(runId)) return null;
  const up = (n) => {
    let at = dir;
    for (let i = 0; i < n; i++) at = path14.dirname(at);
    return path14.basename(at);
  };
  if (up(1) !== "workflows" || up(2) !== "subagents") return null;
  return { runId, sessionId: up(3), agentId };
}
function createWorkflowUsageIngest(store, inScope) {
  const runs = /* @__PURE__ */ new Map();
  const publish = (runId) => {
    const held = runs.get(runId);
    if (!held || !inScope(held.sessionId)) return;
    const payload = workflowUsageOf(runId, held.fold);
    if (payload.agents.length === 0) return;
    store.append("workflow-usage", payload);
  };
  return {
    handle(file, lines, fromStart) {
      const claim = workflowAgentClaimOf(file);
      if (!claim) return false;
      const records = [];
      for (const line of lines) {
        const rec = parseLine(line);
        if (rec) records.push(rec);
      }
      if (records.length === 0) return true;
      let held = runs.get(claim.runId);
      if (!held) {
        held = { sessionId: claim.sessionId, fold: emptyWorkflowUsageFold() };
        runs.set(claim.runId, held);
      }
      if (fromStart) held.fold.agents.delete(claim.agentId);
      foldWorkflowAgentRecords(held.fold, claim.agentId, records);
      publish(claim.runId);
      return true;
    },
    flush() {
      for (const runId of runs.keys()) publish(runId);
    }
  };
}

// src/server/harness/claude/workflow-files.ts
var bagOf = (v) => v !== null && typeof v === "object" ? v : {};
var str4 = (v) => typeof v === "string" && v ? v : void 0;
var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
var arr = (v) => Array.isArray(v) ? v : [];
function resultText2(v) {
  if (typeof v === "string") return v;
  if (v === null || v === void 0) return void 0;
  try {
    return JSON.stringify(v);
  } catch {
    return void 0;
  }
}
var RUN_STATUS = /* @__PURE__ */ new Set(["completed", "killed", "failed", "running"]);
function agentStateOf(rec) {
  if (rec.cached === true) return "cache";
  switch (str4(rec.state)) {
    case "done":
      return "done";
    case "progress":
      return "run";
    // One emitter covers both "queued for a concurrency slot" and "just
    // spawned"; `startedAt` is the only thing that separates them.
    case "start":
      return num(rec.startedAt) === void 0 ? "wait" : "run";
    // `error` is the runtime's one bucket for three different things: the
    // operator skipped it, the classifier refused it, or it threw. Only the
    // last is a failure, and it is the one the console must not bury.
    case "error":
      if (rec.skipped === true) return "null";
      return rec.blocked === true ? "block" : "fail";
    default:
      return "null";
  }
}
function agentOf(rec) {
  const agentId = str4(rec.agentId);
  if (!agentId) return null;
  return {
    agentId,
    state: agentStateOf(rec),
    ...opt("label", str4(rec.label)),
    ...opt("model", str4(rec.model)),
    ...opt("queuedAt", num(rec.queuedAt)),
    ...opt("tokens", num(rec.tokens)),
    ...opt("toolCalls", num(rec.toolCalls)),
    ...opt("attempt", num(rec.attempt)),
    ...opt("prompt", str4(rec.promptPreview)),
    ...opt("phaseIndex", num(rec.phaseIndex)),
    ...opt("phaseTitle", str4(rec.phaseTitle)),
    ...opt("startedAt", num(rec.startedAt)),
    ...opt("durationMs", num(rec.durationMs)),
    ...opt("result", str4(rec.resultPreview)),
    ...opt("lastTool", str4(rec.lastToolName)),
    ...opt("error", str4(rec.error)),
    ...opt("isolation", str4(rec.isolation)),
    ...opt("agentType", str4(rec.agentType))
  };
}
function opt(key2, value) {
  return value === void 0 ? {} : { [key2]: value };
}
function phasesOf(snapshot, progress) {
  const declared = arr(snapshot.phases).map(bagOf);
  return progress.filter((rec) => rec.type === "workflow_phase").map((rec, i) => {
    const title = str4(rec.title) ?? str4(declared[i]?.title) ?? "";
    return { index: num(rec.index) ?? i + 1, title, ...opt("detail", str4(declared[i]?.detail)) };
  });
}
function parseWorkflowJournal(runId, lines) {
  const byId = /* @__PURE__ */ new Map();
  const phases = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = bagOf(JSON.parse(line));
    } catch {
      continue;
    }
    const agentId = str4(rec.agentId);
    if (!agentId) continue;
    const existing = byId.get(agentId);
    if (rec.type === "result") {
      byId.set(agentId, { ...existing, agentId, state: "done", ...opt("result", resultText2(rec.result)) });
    } else if (rec.type === "started" && !existing) {
      const title = str4(rec.phase);
      let phase = phases.find((p) => p.title === title);
      if (title && !phase) phases.push(phase = { index: phases.length + 1, title });
      byId.set(agentId, {
        agentId,
        state: "run",
        ...opt("label", str4(rec.label)),
        ...opt("phaseIndex", phase?.index),
        ...opt("phaseTitle", title)
      });
    }
  }
  return {
    runId,
    status: "running",
    live: true,
    agents: [...byId.values()],
    phases,
    logs: []
  };
}
function parseWorkflowRun(raw) {
  const snapshot = bagOf(raw);
  const runId = str4(snapshot.runId);
  const name = str4(snapshot.workflowName);
  if (!runId || !name) return null;
  const progress = arr(snapshot.workflowProgress).map(bagOf);
  const rawStatus = str4(snapshot.status);
  return {
    runId,
    name,
    status: rawStatus && RUN_STATUS.has(rawStatus) ? rawStatus : "completed",
    startedAt: num(snapshot.startTime) ?? 0,
    phases: phasesOf(snapshot, progress),
    agents: progress.filter((rec) => rec.type === "workflow_agent").map(agentOf).filter((a) => a !== null),
    logs: arr(snapshot.logs).filter((l) => typeof l === "string"),
    live: false,
    ...opt("taskId", str4(snapshot.taskId)),
    ...opt("description", str4(snapshot.summary)),
    ...opt("scriptPath", str4(snapshot.scriptPath)),
    ...opt("script", str4(snapshot.script)),
    ...opt("durationMs", num(snapshot.durationMs)),
    ...opt("agentCount", num(snapshot.agentCount)),
    ...opt("totalTokens", num(snapshot.totalTokens)),
    ...opt("totalToolCalls", num(snapshot.totalToolCalls)),
    ...opt("defaultModel", str4(snapshot.defaultModel)),
    ...opt("result", resultText2(snapshot.result)),
    ...opt("error", str4(snapshot.error))
  };
}
function leanRun(run2) {
  const { script: _script, ...lean } = run2;
  return lean;
}

// src/server/harness/claude/files.ts
var DEFAULT_SWEEP_MS = 5e3;
var TAIL_POLL_MS = 250;
var INGEST_BATCH_RECORDS = 200;
var PENDING_RECORDS = 6e3;
var SUBAGENT_FILE2 = /^agent-a(.+)-[0-9a-f]{16}\.jsonl$/;
var SUBAGENT_TRANSCRIPT = /^agent-(a(?:.+-)?[0-9a-f]{16})\.jsonl$/;
var WORKFLOW_SEGMENT = `${path15.sep}workflows${path15.sep}`;
function chainHas(chain, sessionId) {
  if (!chain) return false;
  return typeof chain === "string" ? chain === sessionId : chain.has(sessionId);
}
function chainKnown(chain) {
  if (!chain) return false;
  return typeof chain === "string" || chain.size > 0;
}
function claimOfTranscript(file, leadSessionId, leadName) {
  if (file.includes(WORKFLOW_SEGMENT)) return null;
  const base = path15.basename(file);
  const known = chainKnown(leadSessionId);
  if (known && base.endsWith(".jsonl") && chainHas(leadSessionId, base.slice(0, -".jsonl".length))) {
    return { agent: leadName, scoped: true };
  }
  const m = SUBAGENT_FILE2.exec(base);
  if (!m) return null;
  if (!known) return { agent: m[1], scoped: false };
  if (!chainHas(leadSessionId, path15.basename(path15.dirname(path15.dirname(file))))) return null;
  return { agent: m[1], scoped: true };
}
function subagentIdOf(file, leadSessionId) {
  if (file.includes(WORKFLOW_SEGMENT)) return null;
  const m = SUBAGENT_TRANSCRIPT.exec(path15.basename(file));
  if (!m) return null;
  if (!chainHas(leadSessionId, path15.basename(path15.dirname(path15.dirname(file))))) return null;
  return m[1];
}
var RUN_ID2 = /^wf_.+$/;
function isWorkflowPath(file) {
  const base = path15.basename(file);
  const dir = path15.dirname(file);
  if (base === "journal.jsonl") return path15.basename(path15.dirname(dir)) === "workflows";
  return base.endsWith(".json") && path15.basename(dir) === "workflows" && RUN_ID2.test(base.slice(0, -".json".length));
}
function workflowClaimOf(file, leadSessionId) {
  const base = path15.basename(file);
  const dir = path15.dirname(file);
  const up = (n) => {
    let at = dir;
    for (let i = 0; i < n; i++) at = path15.dirname(at);
    return path15.basename(at);
  };
  if (base === "journal.jsonl" && up(1) === "workflows" && up(2) === "subagents") {
    const runId = path15.basename(dir);
    if (!RUN_ID2.test(runId)) return null;
    const sessionId = up(3);
    return chainHas(leadSessionId, sessionId) ? { kind: "journal", runId, sessionId } : null;
  }
  if (base.endsWith(".json") && path15.basename(dir) === "workflows" && up(1) !== "subagents") {
    const runId = base.slice(0, -".json".length);
    if (!RUN_ID2.test(runId)) return null;
    const sessionId = up(1);
    return chainHas(leadSessionId, sessionId) ? { kind: "snapshot", runId, sessionId } : null;
  }
  return null;
}
function liveTaskIds(events) {
  const ids = /* @__PURE__ */ new Set();
  for (const ev of events) {
    if (ev.kind === "task") ids.add(ev.payload.id);
    else if (ev.kind === "task-removed") ids.delete(ev.payload.id);
  }
  return ids;
}
async function walk(root) {
  const out = [];
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries2;
    try {
      entries2 = await fs13.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries2) {
      const full = path15.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) out.push(full);
    }
  }
  return out.sort(
    (a, b) => (path15.basename(a) === "config.json" ? 0 : 1) - (path15.basename(b) === "config.json" ? 0 : 1) || a.localeCompare(b)
  );
}
var HEAD_BYTES = 64 * 1024;
async function readHeadLines(file) {
  const fh = await fs13.open(file, "r");
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0);
    const lines = buf.subarray(0, bytesRead).toString("utf8").split("\n");
    if (bytesRead === HEAD_BYTES) lines.pop();
    return lines;
  } finally {
    await fh.close();
  }
}
var CONVERSATIONAL = /* @__PURE__ */ new Set(["user", "assistant", "attachment", "system"]);
function teammateIdentityOf(lines) {
  for (const line of lines) {
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!rec || typeof rec !== "object") continue;
    if (typeof rec.agentName === "string") {
      return {
        agentName: rec.agentName,
        teamName: typeof rec.teamName === "string" ? rec.teamName : void 0
      };
    }
    if (typeof rec.type === "string" && CONVERSATIONAL.has(rec.type)) return null;
  }
  return void 0;
}
function startFileIngest(store, config) {
  const { paths } = config;
  const leadName = config.leadName ?? "team-lead";
  let teamName = config.teamName;
  let leadSessionId = config.leadSessionId;
  const chain = new Set(leadSessionId ? [leadSessionId] : []);
  let leadProjectDir = null;
  const forkParent = /* @__PURE__ */ new Map();
  const forkChecked = /* @__PURE__ */ new Set();
  const tmuxTranscripts = /* @__PURE__ */ new Map();
  const claimOf = (file) => {
    const mate = tmuxTranscripts.get(file);
    return mate ? { agent: mate, scoped: true } : claimOfTranscript(file, chain, leadName);
  };
  let lastConfig = null;
  const sidecars = /* @__PURE__ */ new Map();
  const ownedFiles = /* @__PURE__ */ new Map();
  const marks = /* @__PURE__ */ new Map();
  const unresolvedSidecars = /* @__PURE__ */ new Map();
  const subagentOf = /* @__PURE__ */ new Map();
  const subagentFolds = /* @__PURE__ */ new Map();
  const workflowUsage = createWorkflowUsageIngest(store, (sessionId) => chainHas(chain, sessionId));
  const unresolvedWorkflows = /* @__PURE__ */ new Set();
  const transcriptPaths = /* @__PURE__ */ new Map();
  const notePath = (agent, file) => {
    const files = transcriptPaths.get(agent) ?? /* @__PURE__ */ new Set();
    files.add(file);
    transcriptPaths.set(agent, files);
  };
  const own = (agent, file) => {
    const files = ownedFiles.get(agent) ?? /* @__PURE__ */ new Set();
    files.add(file);
    ownedFiles.set(agent, files);
    notePath(agent, file);
  };
  let closed = false;
  const mark = async (file) => {
    try {
      marks.set(file, (await fs13.stat(file)).mtimeMs);
    } catch {
    }
  };
  const settle = (file) => (p) => p.then(() => mark(file)).catch((err) => logError(`ingest ${file}`, err));
  const appendRoster = () => {
    store.append("roster", {
      config: lastConfig,
      sidecars: [...sidecars].map(([transcriptPath, meta]) => ({ meta, transcriptPath }))
    });
  };
  const pending = /* @__PURE__ */ new Map();
  const PENDING_CAP = 500;
  let pendingRecords = 0;
  const dropPending = (file) => {
    const buf = pending.get(file);
    if (!buf) return;
    pendingRecords -= buf.records.length;
    pending.delete(file);
  };
  const evictPending = () => {
    while (pendingRecords > PENDING_RECORDS) {
      const oldest = pending.keys().next();
      if (oldest.done) return;
      dropPending(oldest.value);
    }
  };
  const usageLedger = new Map(config.usage ?? []);
  const ledgerFiles = /* @__PURE__ */ new Map();
  const noteUsage = (file, agent, records) => {
    const ledger = usageLedger.get(file) ?? /* @__PURE__ */ new Map();
    for (const u of usageRecordsOf(records)) {
      const best = ledger.get(u.messageId);
      if (!best || u.usage.output_tokens > best.usage.output_tokens) ledger.set(u.messageId, u);
    }
    usageLedger.set(file, ledger);
    const files = ledgerFiles.get(agent) ?? /* @__PURE__ */ new Set();
    files.add(file);
    ledgerFiles.set(agent, files);
  };
  const totalsFor = (agent) => {
    const candidates = [...ledgerFiles.get(agent) ?? []];
    const owned = ownedFiles.get(agent);
    const attributable = candidates.filter((f) => owned?.has(f) === true);
    const files = attributable.length > 0 ? attributable : candidates;
    let all;
    if (files.length === 1) {
      all = [...(usageLedger.get(files[0]) ?? /* @__PURE__ */ new Map()).values()];
    } else {
      const best = /* @__PURE__ */ new Map();
      for (const f of files) {
        for (const [id, u] of usageLedger.get(f) ?? []) {
          const prev = best.get(id);
          if (!prev || u.usage.output_tokens > prev.usage.output_tokens) best.set(id, u);
        }
      }
      all = [...best.values()];
    }
    return { costUsd: totalCost(all), tokens: tokensOf(all), split: splitTok(all), ...isPartialTotal(all) ? { partial: true } : {} };
  };
  const transcriptOfSidecar = (file) => file.replace(/\.meta\.json$/, ".jsonl");
  const disowned = /* @__PURE__ */ new Set();
  const deferred = /* @__PURE__ */ new Set();
  const forget = (transcript) => {
    disowned.add(transcript);
    dropPending(transcript);
    usageLedger.delete(transcript);
    for (const files of ledgerFiles.values()) files.delete(transcript);
    for (const files of transcriptPaths.values()) files.delete(transcript);
  };
  const appendTranscript = (agent, records, fromStart, mtimeMs) => {
    const totals = totalsFor(agent);
    for (let i = 0; i < records.length; i += INGEST_BATCH_RECORDS) {
      const payload = {
        agent,
        records: records.slice(i, i + INGEST_BATCH_RECORDS)
      };
      if (fromStart && i === 0) payload.fromStart = true;
      if (i + INGEST_BATCH_RECORDS >= records.length) {
        payload.totals = totals;
        if (mtimeMs !== void 0) payload.mtimeMs = mtimeMs;
      }
      store.append("transcript", payload, agent);
    }
    appendDrainedMail(agent, records);
  };
  const appendDrainedMail = (agent, records) => {
    for (const rec of records) {
      if (rec.type !== "user") continue;
      const content = rec.message?.content;
      if (typeof content !== "string" || !content.includes("<teammate-message")) continue;
      const deliveredAt = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
      if (Number.isNaN(deliveredAt)) continue;
      store.append("mail", { source: "transcript", to: agent, text: content, deliveredAt }, agent);
    }
  };
  const appendSubagent = (transcript, records, fromStart = false) => {
    const known = subagentOf.get(transcript);
    if (!known) return;
    let fold = subagentFolds.get(transcript);
    if (!fold || fromStart) {
      fold = emptySubagentFold();
      subagentFolds.set(transcript, fold);
    }
    if (records.length > 0) foldSubagentRecords(fold, records);
    const payload = {
      toolUseId: known.toolUseId,
      agentId: known.agentId,
      meta: {
        name: known.meta.name,
        agentType: known.meta.agentType,
        model: known.meta.model,
        description: known.meta.description
      },
      digest: digestOf(fold)
    };
    store.append("subagent", payload);
  };
  const adoptSubagent = (transcript, meta) => {
    const toolUseId = meta.toolUseId;
    if (!toolUseId) return;
    const agentId = subagentIdOf(transcript, chain);
    if (!agentId) return;
    const first = !subagentOf.has(transcript);
    subagentOf.set(transcript, { toolUseId, agentId, meta });
    if (!first) return;
    const buffered = pending.get(transcript)?.records ?? [];
    dropPending(transcript);
    appendSubagent(transcript, buffered);
    if (deferred.delete(transcript)) void transcripts.forget(transcript);
    void transcripts.pump(transcript);
  };
  const handleSubagentLines = (transcript, lines, fromStart) => {
    const records = [];
    for (const l of lines) {
      const rec = parseLine(l);
      if (rec) records.push(rec);
    }
    if (records.length === 0) return;
    appendSubagent(transcript, records, fromStart);
  };
  const flushPending = (agent, transcript) => {
    const buf = pending.get(transcript);
    dropPending(transcript);
    if (buf && buf.records.length > 0) appendTranscript(agent, buf.records, false);
  };
  const handleLines = (file, lines, fromStart, mtimeMs) => {
    if (subagentOf.has(file)) {
      handleSubagentLines(file, lines, fromStart);
      return;
    }
    const claim = claimOf(file);
    if (!claim) {
      deferred.add(file);
      return;
    }
    if (disowned.has(file)) return;
    const meta = sidecars.get(file);
    const agent = meta?.name ?? claim.agent;
    notePath(agent, file);
    const records = [];
    for (const l of lines) {
      const rec = parseLine(l);
      if (rec) records.push(rec);
    }
    if (records.length === 0) return;
    noteUsage(file, agent, records);
    const lead = claim.scoped && claim.agent === leadName;
    if (lead) own(leadName, file);
    if (meta || lead || tmuxTranscripts.has(file)) {
      flushPending(agent, file);
      appendTranscript(agent, records, fromStart && (ownedFiles.get(agent)?.size ?? 1) <= 1, mtimeMs);
      return;
    }
    const buf = pending.get(file)?.records ?? [];
    dropPending(file);
    buf.push(...records);
    const kept = buf.slice(-PENDING_CAP);
    pending.set(file, { agent, records: kept });
    pendingRecords += kept.length;
    evictPending();
  };
  const readOwnInboxes = async () => {
    if (!teamName) return;
    const dir = path15.join(config.paths.teams, teamName, "inboxes");
    let names;
    try {
      names = await fs13.readdir(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const entries2 = await readJsonSafe(path15.join(dir, name));
      if (!Array.isArray(entries2)) continue;
      const to = name.replace(/\.json$/, "");
      store.append("mail", { source: "inbox", to, entries: entries2 }, to);
    }
  };
  const handleTeamsJson = async (file, bootSweep = false) => {
    const base = path15.basename(file);
    const dirName = path15.basename(path15.dirname(file));
    if (base === "config.json") {
      if (config.sessionOnly) return;
      if (teamName && dirName !== teamName) return;
      if (!teamName && bootSweep && config.adoptExistingTeams === false) return;
      const cfg = await readJsonSafe(file);
      if (!cfg) return;
      lastConfig = cfg;
      forkChecked.clear();
      const learned = teamName !== cfg.name || leadSessionId !== cfg.leadSessionId;
      teamName = cfg.name;
      leadSessionId = cfg.leadSessionId;
      if (learned) config.onTeam?.({ teamName: cfg.name, leadSessionId: cfg.leadSessionId });
      if (learned) {
        disowned.clear();
        chain.clear();
        if (leadSessionId) chain.add(leadSessionId);
        leadProjectDir = null;
        forkParent.clear();
        forkChecked.clear();
        tmuxTranscripts.clear();
        for (const f of [...pending.keys()]) {
          if (claimOfTranscript(f, chain, leadName)?.scoped !== true) forget(f);
        }
        for (const f of [...usageLedger.keys()]) {
          if (claimOfTranscript(f, chain, leadName)?.scoped !== true) forget(f);
        }
      }
      for (const [f, meta] of unresolvedSidecars) {
        if (meta.taskKind === "in_process_teammate") acceptSidecar(f, meta);
        else adoptSubagent(transcriptOfSidecar(f), meta);
      }
      unresolvedSidecars.clear();
      for (const f of [...unresolvedWorkflows]) await handleWorkflowFile(f);
      if (learned) workflowUsage.flush();
      if (learned) await readOwnInboxes();
      appendRoster();
      return;
    }
    if (dirName !== "inboxes") return;
    if (!teamName || path15.basename(path15.dirname(path15.dirname(file))) !== teamName) return;
    const to = base.replace(/\.json$/, "");
    const entries2 = await readJsonSafe(file);
    if (!Array.isArray(entries2)) return;
    store.append("mail", { source: "inbox", to, entries: entries2 }, to);
  };
  const isRosterMember = (name) => (lastConfig?.members ?? []).some((m) => m.name === name);
  const adoptLeadSessionOf = (transcriptPath) => {
    const sessionDir = path15.basename(path15.dirname(path15.dirname(transcriptPath)));
    if (sessionDir === "" || chain.has(sessionDir)) return;
    chain.add(sessionDir);
    config.onLeadSession?.(sessionDir);
  };
  const acceptSidecar = (file, meta) => {
    const transcriptPath = transcriptOfSidecar(file);
    if (meta.teamName === teamName && isRosterMember(meta.name)) adoptLeadSessionOf(transcriptPath);
    const claim = claimOfTranscript(transcriptPath, chain, leadName);
    if (meta.teamName !== teamName || claim?.scoped !== true) {
      forget(transcriptPath);
      return false;
    }
    sidecars.set(transcriptPath, meta);
    disowned.delete(transcriptPath);
    own(meta.name, transcriptPath);
    flushPending(meta.name, transcriptPath);
    return true;
  };
  const handleProjectsJson = async (file) => {
    if (!file.endsWith(".meta.json")) return;
    const meta = await readJsonSafe(file);
    if (!meta) return;
    if (meta.taskKind !== "in_process_teammate") {
      const transcript = transcriptOfSidecar(file);
      if (!chainKnown(chain)) unresolvedSidecars.set(file, meta);
      else adoptSubagent(transcript, meta);
      forget(transcript);
      return;
    }
    if (!teamName || !leadSessionId) {
      if (teamName && meta.teamName !== teamName) {
        forget(transcriptOfSidecar(file));
        return;
      }
      unresolvedSidecars.set(file, meta);
      return;
    }
    unresolvedSidecars.delete(file);
    if (acceptSidecar(file, meta)) appendRoster();
  };
  const taskDir = () => teamName ?? (config.sessionOnly && leadSessionId ? teamNameFromSessionId(leadSessionId) : void 0);
  const handleTaskJson = async (file) => {
    const dir = taskDir();
    if (dir && path15.basename(path15.dirname(file)) !== dir) return;
    const task = await readJsonSafe(file);
    if (task && typeof task.id === "string") store.append("task", task, task.owner);
  };
  const dropDeletedTasks = async (team) => {
    const known = liveTaskIds(store.replay());
    let names;
    try {
      names = await fs13.readdir(path15.join(paths.tasks, team));
    } catch {
      return;
    }
    const onDisk = new Set(names.filter((n) => n.endsWith(".json")).map((n) => path15.basename(n, ".json")));
    if (onDisk.size === 0) return;
    for (const id of known) if (!onDisk.has(id)) store.append("task-removed", { id });
  };
  const handleSessionJson = async (file) => {
    const doc = await readJsonSafe(file);
    const sid = typeof doc?.sessionId === "string" ? doc.sessionId : path15.basename(file, ".json");
    if (chain.size > 0 && !chain.has(sid)) return;
    const ours2 = chain.has(sid);
    const branch = doc?.gitBranch ?? doc?.branch;
    const sessionName = typeof doc?.name === "string" && doc.name ? doc.name : void 0;
    if (!branch && !(ours2 && sessionName)) return;
    store.append("statusline", { branch, sessionName: ours2 ? sessionName : void 0 }, leadName);
  };
  const handleWorkflowFile = async (file) => {
    if (!chainKnown(chain)) {
      unresolvedWorkflows.add(file);
      return;
    }
    const claim = workflowClaimOf(file, chain);
    if (!claim) return;
    unresolvedWorkflows.delete(file);
    if (claim.kind === "snapshot") {
      const run2 = parseWorkflowRun(await readJsonSafe(file));
      if (run2) store.append("workflow", leanRun(run2));
      return;
    }
    let text;
    try {
      text = await fs13.readFile(file, "utf8");
    } catch {
      return;
    }
    store.append("workflow", parseWorkflowJournal(claim.runId, text.split("\n")));
  };
  const dispatchJson = async (file, root, bootSweep) => {
    if (root === paths.teams) await handleTeamsJson(file, bootSweep);
    else if (root === paths.projects) {
      if (isWorkflowPath(file)) await handleWorkflowFile(file);
      else await handleProjectsJson(file);
    } else if (root === paths.tasks) await handleTaskJson(file);
    else if (root === paths.sessions) await handleSessionJson(file);
  };
  const transcripts = watchAppendOnly(paths.projects, (file, lines, fromStart, mtimeMs) => {
    if (isWorkflowPath(file)) {
      void handleWorkflowFile(file).catch((err) => logError(`ingest ${file}`, err));
      return;
    }
    try {
      if (workflowUsage.handle(file, lines, fromStart)) return;
      handleLines(file, lines, fromStart, mtimeMs);
    } catch (err) {
      logError(`ingest ${file}`, err);
    }
    if (deferred.has(file)) return;
    void fs13.stat(file).then(
      (st) => marks.set(file, st.mtimeMs),
      () => void 0
    );
  }, config.tails);
  const sweepTranscript = async (file) => {
    if (isWorkflowPath(file)) {
      await handleWorkflowFile(file);
      return;
    }
    if (subagentOf.has(file) || workflowAgentClaimOf(file)) {
      await transcripts.pump(file);
      return;
    }
    const claim = claimOf(file);
    if (!claim || disowned.has(file)) return;
    notePath(sidecars.get(file)?.name ?? claim.agent, file);
    if (deferred.delete(file)) await transcripts.forget(file);
    await transcripts.pump(file);
  };
  const drainAgent = async (agent) => {
    for (const file of transcriptPaths.get(agent) ?? []) await transcripts.pump(file);
  };
  const pollTails = async () => {
    const files = /* @__PURE__ */ new Set();
    for (const set of transcriptPaths.values()) for (const file of set) files.add(file);
    await Promise.all([...files].map((file) => transcripts.pump(file)));
  };
  const adoptTmuxTranscript = async (file, agent) => {
    if (tmuxTranscripts.get(file) === agent) return;
    tmuxTranscripts.set(file, agent);
    disowned.delete(file);
    own(agent, file);
    if (deferred.delete(file)) await transcripts.forget(file);
    await transcripts.pump(file);
  };
  const growForkChain = async (files) => {
    if (!leadSessionId) return;
    if (!leadProjectDir) {
      const own2 = files.find((f) => path15.basename(f) === `${leadSessionId}.jsonl`);
      if (own2) leadProjectDir = path15.dirname(own2);
    }
    if (!leadProjectDir) return;
    for (const file of files) {
      if (!file.endsWith(".jsonl") || path15.dirname(file) !== leadProjectDir) continue;
      const stem = path15.basename(file, ".jsonl");
      if (forkChecked.has(stem) || SUBAGENT_FILE2.test(path15.basename(file))) continue;
      let lines;
      try {
        lines = await readHeadLines(file);
      } catch {
        continue;
      }
      let parsed;
      try {
        parsed = JSON.parse(lines[0] ?? "");
      } catch {
        continue;
      }
      const parent = parsed.forkedFrom?.sessionId;
      if (parent) forkParent.set(stem, parent);
      const identity = teammateIdentityOf(lines);
      if (identity === void 0) continue;
      forkChecked.add(stem);
      if (identity && teamName && identity.teamName === teamName && isRosterMember(identity.agentName)) {
        await adoptTmuxTranscript(file, identity.agentName);
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, parent] of forkParent) {
        if (chain.has(parent) && !chain.has(id)) {
          chain.add(id);
          changed = true;
        }
      }
    }
  };
  let swept = false;
  const sweep = async () => {
    const bootSweep = !swept;
    swept = true;
    for (const root of [paths.teams, paths.projects, paths.tasks, paths.sessions]) {
      const files = await walk(root);
      if (root === paths.projects) await growForkChain(files);
      const drains = [];
      for (const file of files) {
        if (closed) return;
        let st;
        try {
          st = await fs13.stat(file);
        } catch {
          continue;
        }
        if ((marks.get(file) ?? -1) >= st.mtimeMs) continue;
        marks.set(file, st.mtimeMs);
        if (file.endsWith(".jsonl")) drains.push({ file, mtimeMs: st.mtimeMs });
        else if (file.endsWith(".json")) await dispatchJson(file, root, bootSweep);
      }
      const tasksOf = root === paths.tasks ? taskDir() : void 0;
      if (tasksOf) await dropDeletedTasks(tasksOf);
      drains.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const drain2 of drains) {
        if (closed) return;
        await sweepTranscript(drain2.file);
      }
    }
  };
  const watchers = [
    transcripts,
    watchJsonTree(paths.projects, (file) => {
      void settle(file)(isWorkflowPath(file) ? handleWorkflowFile(file) : handleProjectsJson(file));
    }),
    watchJsonTree(paths.teams, (file) => {
      void settle(file)(handleTeamsJson(file));
    }),
    watchJsonTree(paths.tasks, (file) => {
      void settle(file)(handleTaskJson(file));
    }),
    watchJsonTree(paths.sessions, (file) => {
      void settle(file)(handleSessionJson(file));
    })
  ];
  const interval = config.sweepIntervalMs ?? DEFAULT_SWEEP_MS;
  let sweeping = null;
  const timer = interval > 0 ? setInterval(() => {
    if (sweeping) return;
    sweeping = sweep().catch((err) => logError("reconciliation sweep", err)).finally(() => {
      sweeping = null;
    });
  }, interval) : null;
  timer?.unref?.();
  const pollMs = config.tailPollMs ?? TAIL_POLL_MS;
  const poll = pollMs > 0 ? setInterval(() => {
    void pollTails().catch((err) => logError("tail poll", err));
  }, pollMs) : null;
  poll?.unref?.();
  return {
    sweep,
    drainAgent,
    close() {
      closed = true;
      if (timer) clearInterval(timer);
      if (poll) clearInterval(poll);
      const tails = transcripts.states();
      for (const f of [...deferred, ...pending.keys(), ...subagentOf.keys()]) tails.delete(f);
      for (const f of tails.keys()) if (workflowAgentClaimOf(f)) tails.delete(f);
      for (const w of watchers) w.close();
      return { tails, usage: usageLedger };
    }
  };
}

// src/server/harness/claude/ask-context.ts
import { promises as fs14 } from "node:fs";
var TAIL_BYTES = 256 * 1024;
var ASK_FLUSH_WAIT_MS = 2e3;
var ASK_FLUSH_POLL_MS = 100;
var blocksOf2 = (rec) => rec.type === "assistant" && Array.isArray(rec.message?.content) ? rec.message.content : [];
var parseRecs = (lines) => lines.map(parseLine).filter((r) => r !== null);
function pendingAsk(recs) {
  const answered = /* @__PURE__ */ new Set();
  for (const rec of recs) {
    const content = rec.type === "user" ? rec.message?.content : void 0;
    if (Array.isArray(content)) {
      for (const b of content) if (b?.type === "tool_result") answered.add(b.tool_use_id);
    }
  }
  for (let i = recs.length - 1; i >= 0; i--) {
    const blocks = blocksOf2(recs[i]);
    for (let k = blocks.length - 1; k >= 0; k--) {
      if (blocks[k]?.type === "tool_use" && blocks[k].name === "AskUserQuestion" && !answered.has(blocks[k].id)) {
        return { at: i, blockAt: k };
      }
    }
  }
  return void 0;
}
function contextOf(recs) {
  if (recs.length === 0) return void 0;
  const call = pendingAsk(recs);
  const at = call?.at ?? recs.length - 1;
  const blockAt = call?.blockAt ?? blocksOf2(recs[at]).length;
  for (let i = at; i >= 0; i--) {
    if (recs[i].type === "user") return void 0;
    const blocks = blocksOf2(recs[i]);
    for (let k = (i === at ? blockAt : blocks.length) - 1; k >= 0; k--) {
      const b = blocks[k];
      if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) return b.text.trim();
    }
  }
  return void 0;
}
async function readTailLines(file, maxBytes = TAIL_BYTES) {
  const fh = await fs14.open(file, "r");
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const lines = buf.toString("utf8").split("\n");
    return start > 0 ? lines.slice(1) : lines;
  } finally {
    await fh.close();
  }
}
async function readAskContext(file, waitMs = ASK_FLUSH_WAIT_MS, everyMs = ASK_FLUSH_POLL_MS) {
  if (!file) return void 0;
  try {
    const until = Date.now() + waitMs;
    for (; ; ) {
      const recs = parseRecs(await readTailLines(file));
      if (pendingAsk(recs) || Date.now() >= until) return contextOf(recs);
      await new Promise((r) => setTimeout(r, everyMs));
    }
  } catch {
    return void 0;
  }
}

// src/server/harness/claude/hooks.ts
var bagOf2 = (v) => v !== null && typeof v === "object" ? v : {};
var str5 = (v) => typeof v === "string" ? v : void 0;
var num2 = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
var SUBAGENT_ID = /^a(.+)-[0-9a-f]{16}$/;
function agentNameFrom(raw, leadName = "team-lead") {
  const id = str5(raw);
  if (!id) return leadName;
  const at = id.indexOf("@");
  if (at > 0) return id.slice(0, at);
  const m = SUBAGENT_ID.exec(id);
  return m ? m[1] : id;
}
function isForeign(b) {
  if (typeof b.cursor_version === "string") return true;
  const harness = str5(b.harness);
  return harness !== void 0 && harness !== "claude";
}
function pctOf(raw) {
  const n = num2(raw);
  if (n !== void 0) return n;
  const b = bagOf2(raw);
  return num2(b.used_pct) ?? num2(b.utilization) ?? num2(b.percent);
}
function resetOf(raw) {
  const b = bagOf2(raw);
  return str5(b.resets_at) ?? str5(b.reset_at) ?? str5(b.resetsAt);
}
var KINDS = {
  PermissionRequest: "permission",
  UserPromptSubmit: "prompt",
  SessionEnd: "session-end",
  PostToolUse: "tool-done"
};
function translateHook(b, leadName) {
  const name = str5(b.hook_event_name) ?? "";
  return {
    route: "hook",
    kind: KINDS[name] ?? "other",
    name,
    agent: agentNameFrom(b.agent_id, leadName),
    scoped: !!str5(b.agent_id),
    session: str5(b.session_id),
    tool: str5(b.tool_name),
    input: b.tool_input,
    text: str5(b.message) ?? str5(b.prompt),
    transcript: str5(b.transcript_path),
    timeoutMs: num2(b.timeout)
  };
}
var claudeHooks = {
  translate(route, payload, leadName) {
    const b = bagOf2(payload);
    if (isForeign(b)) return void 0;
    if (route === "hook") return translateHook(b, leadName);
    if (route === "statusline") {
      const cost = bagOf2(b.cost);
      const window = bagOf2(b.context_window);
      const limits = bagOf2(b.rate_limits);
      return {
        route: "statusline",
        agent: agentNameFrom(b.agent_id, leadName),
        totalCostUsd: num2(cost.total_cost_usd),
        contextTokens: num2(window.used_tokens) ?? num2(window.input_tokens),
        contextWindow: num2(window.max_tokens) ?? num2(window.context_window_size),
        branch: str5(b.gitBranch) ?? str5(b.branch),
        fiveHourPct: pctOf(limits.five_hour),
        sevenDayPct: pctOf(limits.seven_day),
        resetsAt: resetOf(limits.five_hour)
      };
    }
    const rows = [];
    for (const raw of Array.isArray(b.tasks) ? b.tasks : []) {
      const t = bagOf2(raw);
      if (str5(t.type) !== "in_process_teammate") continue;
      rows.push({
        agent: agentNameFrom(t.agentId ?? t.agent_id ?? t.name, leadName),
        tokenCount: num2(t.tokenCount),
        contextWindowSize: num2(t.contextWindowSize),
        status: str5(t.status),
        model: str5(t.model)
      });
    }
    return { route: "substatus", rows };
  },
  answer(_request, reply) {
    if (reply.kind === "reminder") {
      return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: reply.text } };
    }
    if (reply.kind !== "permission" || reply.outcome.decision === "withdrawn") return {};
    const { outcome } = reply;
    return {
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: outcome.decision === "allow" ? { behavior: "allow", ...outcome.updatedInput ? { updatedInput: outcome.updatedInput } : {} } : { behavior: "deny", message: outcome.reason ?? "" }
      }
    };
  },
  askContext: (transcript) => readAskContext(transcript)
};

// src/server/harness/claude/look.ts
import { promises as fs15 } from "node:fs";
import path16 from "node:path";

// src/server/harness/claude/teams.ts
function teamOfSession(teams, drivers, chain) {
  const ids = new Set(chain);
  return teams.filter((t) => ids.has(t.leadSessionId) || ids.has(drivers.get(t.name) ?? "")).sort((a, b) => b.members - a.members)[0];
}
function autoTeam(teams) {
  const live = teams.filter((t) => t.live);
  const real = live.filter((t) => t.members >= 2);
  return [...real.length > 0 ? real : live].sort(
    (a, b) => Number(b.leadAlive) - Number(a.leadAlive) || b.createdAt - a.createdAt
  )[0];
}

// src/server/harness/claude/look.ts
function createLook(roots, made) {
  let walking = made ? Promise.resolve(made) : void 0;
  let reading;
  const walk3 = () => walking ??= walkTeams(roots.teams, roots.sessions, "", roots.projects);
  const sessions = () => walking ? walking.then((w) => w.sessions) : reading ??= readSessions(roots.sessions);
  const dirOf = async (id) => id === "" ? null : sessionProjectDir(roots.projects, id, (await sessions()).cwds.get(id));
  const targetOf2 = (team, asked = "", about = asked) => {
    const session = team.leadSessionId || asked;
    return { key: team.name, team: team.name, session, about: about || session, members: team.members, known: true };
  };
  return {
    async resolve(key2) {
      const { teams, drivers } = await walk3();
      const team = teamOfSession(teams, drivers, await forkChainOf(roots.projects, key2));
      if (!team) return { key: key2, session: key2, about: key2, members: 1, known: await dirOf(key2) !== null };
      const driver = drivers.get(team.name) ?? "";
      return targetOf2(team, key2, await dirOf(driver) ? driver : key2);
    },
    async resolveTeam(name) {
      let exists = false;
      try {
        exists = (await fs15.stat(path16.join(roots.teams, name))).isDirectory();
      } catch {
      }
      if (!exists) return { missing: `no team ${name}` };
      const config = await readJsonSafe(path16.join(roots.teams, name, "config.json"));
      if (!config || typeof config.name !== "string" || !Array.isArray(config.members)) {
        logError(`select ${name}`, new Error("config.json is missing or unreadable"));
        return { missing: `teams/${name}/config.json is missing or unreadable` };
      }
      const session = typeof config.leadSessionId === "string" ? config.leadSessionId : "";
      return { target: { key: name, team: name, session, about: session, members: config.members.length, known: true } };
    },
    async preferred(current) {
      const { teams } = await walk3();
      const team = teams.find((t) => t.name === current && t.members >= 2 && t.live) ?? autoTeam(teams);
      return team && targetOf2(team);
    },
    async facts(session, members) {
      if (session === "" && members < 2) return {};
      const { names } = await sessions();
      const dir = await dirOf(session);
      const meta = dir ? await transcriptMeta(`${dir}.jsonl`) : {};
      return {
        sessionName: names.get(session) ?? meta.title,
        branch: meta.branch,
        plannedMode: meta.mode,
        ...dir || members >= 2 ? { observedMode: (await modeOfSession(dir, members)).observedMode } : {}
      };
    }
  };
}

// src/server/harness/claude/mailbox.ts
var import_proper_lockfile = __toESM(require_proper_lockfile(), 1);
import { promises as fs16 } from "node:fs";
import { randomUUID as randomUUID5 } from "node:crypto";
import os from "node:os";
import path17 from "node:path";
var teamsRoot = path17.join(os.homedir(), ".claude", "teams");
function setTeamsRoot(root) {
  teamsRoot = root;
}
async function colorOf(teamName, agent) {
  const config = await readJsonSafe(path17.join(teamsRoot, teamName, "config.json"));
  return config?.members.find((m) => m.name === agent)?.color;
}
var SAFE_NAME = /^[A-Za-z0-9_-]+$/;
async function sendToInbox(teamName, toAgent, body) {
  if (!SAFE_NAME.test(teamName) || !SAFE_NAME.test(toAgent)) {
    throw new Error(`refusing to write an inbox for ${JSON.stringify(`${teamName}/${toAgent}`)}`);
  }
  const from = body.from ?? "team-lead";
  const dir = path17.join(teamsRoot, teamName, "inboxes");
  const file = path17.join(dir, `${toAgent}.json`);
  if (!path17.resolve(file).startsWith(path17.resolve(dir) + path17.sep)) {
    throw new Error(`refusing to write ${file} outside ${dir}`);
  }
  await fs16.mkdir(dir, { recursive: true });
  const color = await colorOf(teamName, from);
  const msgId = randomUUID5();
  const release = await import_proper_lockfile.default.lock(file, {
    lockfilePath: `${file}.lock`,
    realpath: false,
    retries: { retries: 20, minTimeout: 10, maxTimeout: 200 }
  });
  try {
    const existing = await readJsonSafe(file) ?? [];
    const entry = {
      from,
      text: body.text,
      summary: body.summary,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      color,
      msgV: 1,
      msg_id: msgId,
      type: "message",
      read: false
    };
    await atomicWrite(file, JSON.stringify([...Array.isArray(existing) ? existing : [], entry], null, 2));
  } finally {
    await release();
  }
  return { msgId };
}

// src/server/harness/claude/index.ts
var CLAUDE_INFO = {
  id: "claude",
  label: "claude",
  capabilities: CLAUDE_CAPABILITIES
};
function countRunning(facts) {
  if (facts.folderError !== void 0) throw facts.folderError;
  return facts.live.size + facts.unreadable.size;
}
function createClaudeHarness({ home, cwd }) {
  const roots = {
    teams: path18.join(home, "teams"),
    sessions: path18.join(home, "sessions"),
    projects: path18.join(home, "projects"),
    tasks: path18.join(home, "tasks")
  };
  setTeamsRoot(roots.teams);
  return {
    info: CLAUDE_INFO,
    hooks: claudeHooks,
    look: () => createLook(roots),
    async listLive(current) {
      const listing = await listLive(roots.teams, roots.sessions, roots.projects, current);
      return { rows: listing.rows, running: countRunning(listing.walk.sessions), look: createLook(roots, listing.walk) };
    },
    async initial({ team, session }) {
      const look = createLook(roots);
      if (team) {
        const found = await look.resolveTeam(team);
        if ("target" in found) {
          const lead = found.target.session || (session ?? "");
          return { ...found.target, session: lead, about: lead };
        }
        return { key: team, team, session: session ?? "", about: session ?? "", members: 1, known: false };
      }
      return session ? look.resolve(session) : look.preferred("");
    },
    open(target, sink, { marker, onTarget } = {}) {
      const ingest = startFileIngest(sink, {
        paths: roots,
        teamName: target?.team,
        leadSessionId: target?.session || void 0,
        sessionOnly: target !== void 0 && target.team === void 0,
        // Every team on disk was judged before this target was chosen.
        adoptExistingTeams: false,
        ...marker,
        onTeam: ({ teamName, leadSessionId }) => onTarget?.({ team: teamName, session: leadSessionId }),
        onLeadSession: (session) => onTarget?.({ session })
      });
      return { load: ingest.sweep, activity: ingest.drainAgent, close: ingest.close };
    },
    async workflowScript(session, runId, known) {
      const { cwds } = await readSessions(roots.sessions);
      const dir = await sessionProjectDir(roots.projects, session, cwds.get(session) ?? cwd);
      return dir ? workflowScriptOf(dir, runId, known) : null;
    },
    async running(except) {
      const facts = await readSessions(roots.sessions);
      return countRunning(facts) - (except !== void 0 && facts.live.has(except) ? 1 : 0);
    },
    listPast: () => listPast(roots.projects, roots.sessions),
    messaging: { send: (team, to, message) => sendToInbox(team, to, message) },
    // `claude --resume` finds a session only from the folder it started in.
    resume: (row) => `cd '${row.resumeFrom.replaceAll("'", `'\\''`)}' && claude --resume ${row.id}`
  };
}

// src/server/harness/cursor/index.ts
import path22 from "node:path";

// src/server/harness/cursor/discovery.ts
import { readdir, readFile, stat } from "node:fs/promises";
import path19 from "node:path";

// src/server/harness/cursor/records.ts
var bagOf3 = (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? v : {};
var str6 = (v) => typeof v === "string" ? v : void 0;
function parseCursorLine(raw) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return void 0;
  }
  const b = bagOf3(value);
  if (b.type === "turn_ended") return { kind: "turn-ended" };
  if (b.role !== "user" && b.role !== "assistant") return void 0;
  const content = bagOf3(b.message).content;
  if (!Array.isArray(content)) return void 0;
  const blocks = [];
  for (const raw2 of content) {
    const c = bagOf3(raw2);
    if (c.type === "text" && typeof c.text === "string") blocks.push({ type: "text", text: c.text });
    else if (c.type === "tool_use" && typeof c.name === "string") blocks.push({ type: "tool_use", name: c.name, input: c.input });
  }
  return blocks.length > 0 ? { kind: "message", role: b.role, blocks } : void 0;
}
var recordId = (session, line, block) => `cursor:${session}:${line}:${block}`;
function toolNameOf(block) {
  return block.name === "CallDynamicTool" ? str6(bagOf3(block.input).toolName) ?? block.name : block.name;
}
function toolInputOf(block) {
  return block.name === "CallDynamicTool" ? bagOf3(block.input).arguments : block.input;
}
function toolKey(name, input) {
  const i = bagOf3(input);
  const main2 = name === "Shell" ? str6(i.command) : name === "Grep" ? str6(i.pattern) : name === "Glob" ? str6(i.glob_pattern) ?? str6(i.pattern) : name === "Task" ? str6(i.description) : str6(i.path) ?? str6(i.file_path) ?? str6(i.target_file);
  return main2 === void 0 ? name : `${name}\0${main2}`;
}
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var STAMP = /<timestamp>[A-Za-z]+, ([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}) (AM|PM) \(UTC(?:([+-])(\d{1,2})(?::(\d{2}))?)?\)<\/timestamp>/;
function promptTimeOf(text) {
  const m = STAMP.exec(text);
  if (!m) return void 0;
  const month = MONTHS.indexOf(m[1]);
  if (month < 0) return void 0;
  let hour = Number(m[4]) % 12;
  if (m[6] === "PM") hour += 12;
  const offsetMin = m[7] ? (m[7] === "-" ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9] ?? 0)) : 0;
  const ms = Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5])) - offsetMin * 6e4;
  return new Date(ms).toISOString();
}
function promptTextOf(text) {
  const query = /<user_query>\n?([\s\S]*?)\n?<\/user_query>/.exec(text);
  return (query ? query[1] : text.replace(/<timestamp>[\s\S]*?<\/timestamp>\n?/, "")).trim();
}
function toRecord(session, line, parsed, at) {
  if (parsed.kind !== "message") return void 0;
  const uuid = recordId(session, line, 0);
  if (parsed.role === "user") {
    const text = parsed.blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n");
    return { type: "user", uuid, timestamp: promptTimeOf(text) ?? at, message: { role: "user", content: promptTextOf(text) } };
  }
  const content = parsed.blocks.map(
    (b, i) => b.type === "text" ? { type: "text", text: b.text } : { type: "tool_use", id: recordId(session, line, i), name: toolNameOf(b), input: toolInputOf(b) }
  );
  return { type: "assistant", uuid, timestamp: at, message: { role: "assistant", content } };
}
function titleOf(lines) {
  for (const l of lines) {
    if (l.kind !== "message" || l.role !== "user") continue;
    const text = l.blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n");
    const title = promptTextOf(text).split("\n")[0].slice(0, 120);
    if (title) return title;
  }
  return void 0;
}
function folderOf2(lines) {
  for (const l of lines) {
    if (l.kind !== "message") continue;
    for (const b of l.blocks) {
      if (b.type !== "tool_use") continue;
      const i = bagOf3(toolInputOf(b));
      const p = str6(i.path) ?? str6(i.file_path) ?? str6(i.target_directory);
      if (p?.startsWith("/")) return /\.[A-Za-z0-9]+$/.test(p) ? p.slice(0, p.lastIndexOf("/")) || "/" : p;
    }
  }
  return void 0;
}
function taskCallsOf(session, line, parsed) {
  if (!parsed || parsed.kind !== "message" || parsed.role !== "assistant") return [];
  return parsed.blocks.flatMap((b, i) => {
    if (b.type !== "tool_use" || toolNameOf(b) !== "Task") return [];
    const input = bagOf3(toolInputOf(b));
    return [{ id: recordId(session, line, i), description: str6(input.description), subagentType: str6(input.subagent_type) }];
  });
}

// src/server/harness/cursor/discovery.ts
var LIVE_WINDOW_MS = 15 * 6e4;
async function entries(dir) {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}
async function findSessions(projectsRoot) {
  const out = [];
  for (const project2 of await entries(projectsRoot)) {
    const transcripts = path19.join(projectsRoot, project2, "agent-transcripts");
    for (const id of await entries(transcripts)) {
      const dir = path19.join(transcripts, id);
      const file = path19.join(dir, `${id}.jsonl`);
      let mtimeMs;
      try {
        mtimeMs = (await stat(file)).mtimeMs;
      } catch {
        continue;
      }
      const subagents = (await entries(path19.join(dir, "subagents"))).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -".jsonl".length));
      out.push({ id, file, dir, mtimeMs, subagents });
    }
  }
  return out;
}
async function walk2(projectsRoot, now) {
  return { sessions: await findSessions(projectsRoot), now };
}
function isLive(s, journal, now) {
  const j = journal.get(s.id);
  if (j?.ended !== void 0) return false;
  return now - Math.max(s.mtimeMs, j?.lastSeen ?? 0) < LIVE_WINDOW_MS;
}
async function linesOf2(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((raw) => {
    const parsed = raw ? parseCursorLine(raw) : void 0;
    return parsed ? [parsed] : [];
  });
}
async function describe2(s, journal) {
  const lines = await linesOf2(s.file);
  const last = lines.at(-1);
  return {
    title: titleOf(lines) ?? `session-${s.id.slice(0, 8)}`,
    folder: journal.get(s.id)?.folder ?? folderOf2(lines) ?? "",
    busy: last !== void 0 && last.kind !== "turn-ended"
  };
}
function resumeCommand(folder, id) {
  return folder ? `cd '${folder.replaceAll("'", `'\\''`)}' && cursor-agent --resume ${id}` : `cursor-agent --resume ${id}`;
}
var modeOf2 = (s) => s.subagents.length > 0 ? "subagents" : "solo";
async function rowOf(s, journal, current) {
  const { title, folder, busy } = await describe2(s, journal);
  const key2 = sessionKey("cursor", s.id);
  return {
    id: key2,
    harness: "cursor",
    title,
    members: 1,
    folder,
    busy,
    current: key2 === current,
    observedMode: modeOf2(s),
    ...s.subagents.length > 0 ? { subagents: s.subagents.length } : {}
  };
}
async function pastOf(s, journal) {
  const { title, folder } = await describe2(s, journal);
  return {
    id: sessionKey("cursor", s.id),
    harness: "cursor",
    title,
    folder,
    resumeFrom: folder,
    observedMode: modeOf2(s),
    ...s.subagents.length > 0 ? { subagents: s.subagents.length } : {},
    endedAt: Math.max(s.mtimeMs, journal.get(s.id)?.ended ?? 0)
  };
}
var targetOf = (key2, known) => ({ key: key2, session: key2, about: key2, members: 1, known });
function createCursorLook(projectsRoot, journal, now, read2) {
  let pending = read2 ? Promise.resolve(read2) : void 0;
  const sessions = () => pending ??= walk2(projectsRoot, now());
  const find = async (key2) => {
    const { harness, id } = parseSessionKey(key2);
    return harness === "cursor" ? (await sessions()).sessions.find((s) => s.id === id) : void 0;
  };
  return {
    resolve: async (key2) => targetOf(key2, await find(key2) !== void 0),
    resolveTeam: async (name) => ({ missing: `Cursor has no teams (asked for ${name})` }),
    async preferred(current) {
      const { sessions: all, now: at } = await sessions();
      const live = all.filter((s) => isLive(s, journal, at));
      const shown = live.find((s) => sessionKey("cursor", s.id) === current);
      const pick = shown ?? live.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
      return pick ? targetOf(sessionKey("cursor", pick.id), true) : void 0;
    },
    async facts(session) {
      const s = await find(session);
      if (!s) return {};
      return { sessionName: (await describe2(s, journal)).title, observedMode: modeOf2(s) };
    }
  };
}

// src/server/harness/cursor/feed.ts
import { readdir as readdir2, readFile as readFile2, stat as stat2 } from "node:fs/promises";
import path20 from "node:path";
var LEAD = "team-lead";
var fresh = () => ({ lines: 0, open: [], results: 0, waiting: [], usage: 0, ended: false, finished: [] });
var iso = (ms) => new Date(ms).toISOString();
var turnCap = (j) => j?.ended ?? j?.turnEnded ?? Infinity;
async function subagentIds(dir) {
  const folder = path20.join(dir, "subagents");
  let names;
  try {
    names = (await readdir2(folder)).filter((f) => f.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const born = await Promise.all(names.map(async (f) => ({ f, t: (await stat2(path20.join(folder, f))).birthtimeMs })));
  return born.sort((a, b) => a.t - b.t).map(({ f }) => f.slice(0, -".jsonl".length));
}
async function newLines(file, from) {
  let text;
  try {
    text = await readFile2(file, "utf8");
  } catch {
    return [];
  }
  const whole = text.slice(0, text.lastIndexOf("\n") + 1);
  return whole.split("\n").slice(0, -1).map((raw, i) => ({ n: i + 1, raw })).slice(from);
}
async function readStream(file, id, state, journal, now, opts = {}) {
  const { tasks } = opts;
  const out = [];
  const made = /* @__PURE__ */ new Map();
  const lineAt = Math.min(now, opts.cap ?? Infinity, turnCap(journal.get(id)));
  for (const { n, raw } of await newLines(file, state.lines)) {
    state.lines = n;
    const parsed = parseCursorLine(raw);
    if (!parsed) continue;
    if (parsed.kind === "turn-ended") {
      state.ended = true;
      continue;
    }
    state.ended = false;
    if (tasks) tasks.push(...taskCallsOf(id, n, parsed));
    const stamp = state.stamped ? lineAt : Math.min(lineAt, opts.earliest ?? Infinity);
    const rec = toRecord(id, n, parsed, iso(stamp));
    if (!rec) continue;
    state.stamped = true;
    const model = journal.get(id)?.model;
    if (rec.type === "assistant" && model) rec.message = { ...rec.message, model };
    out.push(rec);
    for (const b of rec.message?.content ?? []) {
      if (b.type !== "tool_use" || !b.id || !b.name) continue;
      state.open.push({ id: b.id, key: toolKey(b.name, b.input), name: b.name, at: stamp });
      made.set(b.id, rec);
    }
  }
  const j = journal.get(id);
  if (j) {
    state.waiting.push(...j.results.slice(state.results));
    state.results = j.results.length;
    const still = [];
    for (const result of state.waiting) {
      const owed = state.finished.indexOf(result.key);
      if (owed >= 0) {
        state.finished.splice(owed, 1);
        continue;
      }
      const i = state.open.findIndex((c) => c.key === result.key);
      const at2 = i >= 0 ? i : result.key === result.name ? state.open.findIndex((c) => c.name === result.name) : -1;
      if (at2 < 0) {
        still.push(result);
        continue;
      }
      const [call] = state.open.splice(at2, 1);
      const rec = made.get(call.id);
      if (rec && call.at !== void 0 && call.at > result.at) {
        rec.timestamp = iso(result.at);
        for (const c of state.open) if (made.get(c.id) === rec) c.at = result.at;
        call.at = result.at;
      }
      const returned = Math.max(result.at, call.at ?? -Infinity);
      (state.returned ??= {})[call.id] = returned;
      out.push({
        type: "user",
        uuid: `cursor:${id}:result:${call.id}`,
        timestamp: iso(returned),
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: result.output ?? result.error ?? "", is_error: result.error !== void 0 }] }
      });
    }
    state.waiting = j.ended !== void 0 ? [] : still;
    for (const turn of j.usage.slice(state.usage)) {
      const uuid = `cursor:${id}:usage:${state.usage}`;
      state.usage += 1;
      out.push({
        type: "assistant",
        uuid,
        timestamp: iso(turn.at),
        message: {
          // Never blank: a blank model falls back to a Claude price in the catalog.
          id: uuid,
          role: "assistant",
          model: j.model ?? "cursor-unknown",
          content: [],
          usage: { input_tokens: turn.input, output_tokens: turn.output, cache_read_input_tokens: turn.cacheRead, cache_creation_input_tokens: turn.cacheWrite }
        }
      });
    }
  }
  return out;
}
function openCursorFeed(opts) {
  const { projectsRoot, journal, target, sink } = opts;
  const now = opts.now ?? Date.now;
  const id = target ? parseSessionKey(target.session).id : void 0;
  const marker = opts.marker ? structuredClone(opts.marker) : { main: fresh(), subagents: {}, order: [], tasks: [], folds: {} };
  const { tasks, folds } = marker;
  let session;
  let closed = false;
  let chain = Promise.resolve();
  const readOnce = async () => {
    if (closed || !id) return;
    session ??= (await findSessions(projectsRoot)).find((s) => s.id === id);
    if (!session || closed) return;
    const at = now();
    const fromStart = marker.main.lines === 0;
    const own = await readStream(session.file, id, marker.main, journal, at, { tasks });
    const leadCap = turnCap(journal.get(id));
    const subs = [];
    for (const sub of await subagentIds(session.dir)) {
      if (!marker.order.includes(sub)) marker.order.push(sub);
      const state = marker.subagents[sub] ??= fresh();
      const call = tasks[marker.order.indexOf(sub)];
      const cap3 = Math.min(leadCap, (call && marker.main.returned?.[call.id]) ?? Infinity);
      const j = journal.get(sub);
      const recs = await readStream(path20.join(session.dir, "subagents", `${sub}.jsonl`), sub, state, journal, at, {
        cap: cap3,
        earliest: j?.started ?? j?.firstSeen
      });
      subs.push({ sub, recs });
    }
    if (closed) return;
    for (const { sub } of subs) {
      const call = tasks[marker.order.indexOf(sub)];
      const open = call ? marker.main.open.findIndex((c) => c.id === call.id) : -1;
      if (!marker.subagents[sub].ended || open < 0) continue;
      const [closedCall] = marker.main.open.splice(open, 1);
      marker.main.finished.push(closedCall.key);
      const returned = Math.max(Math.min(at, leadCap), closedCall.at ?? -Infinity);
      (marker.main.returned ??= {})[call.id] = returned;
      own.push({
        type: "user",
        uuid: `cursor:${id}:result:${call.id}`,
        timestamp: iso(returned),
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "finished" }] }
      });
    }
    if (own.length > 0) {
      const payload = { agent: LEAD, records: own, ...fromStart ? { fromStart: true } : {} };
      sink.append("transcript", payload, LEAD);
    }
    const ended = journal.get(id)?.ended;
    if (ended !== void 0 && marker.idled !== ended) {
      marker.idled = ended;
      const stop = { event: "Stop", agent: LEAD };
      sink.append("hook", stop, LEAD);
    }
    for (const { sub, recs } of subs) {
      const call = tasks[marker.order.indexOf(sub)];
      if (!call || recs.length === 0 && folds[sub]) continue;
      const fold = folds[sub] ??= emptySubagentFold();
      foldSubagentRecords(fold, recs);
      const payload = {
        toolUseId: call.id,
        agentId: sub,
        meta: { agentType: call.subagentType, description: call.description, model: journal.get(sub)?.model },
        digest: digestOf(fold)
      };
      sink.append("subagent", payload);
    }
  };
  const read2 = () => chain = chain.then(readOnce, readOnce);
  const timer = setInterval(() => void read2(), opts.pollMs ?? 1e3);
  timer.unref();
  return {
    load: read2,
    activity: () => read2(),
    close() {
      closed = true;
      clearInterval(timer);
      return structuredClone(marker);
    }
  };
}

// src/server/harness/cursor/hooks.ts
var MIN_CURSOR_VERSION = "2026.09.10";
var bagOf4 = (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? v : {};
var str7 = (v) => typeof v === "string" && v !== "" ? v : void 0;
var KINDS2 = {
  beforeSubmitPrompt: "prompt",
  sessionEnd: "session-end",
  postToolUse: "tool-done",
  postToolUseFailure: "tool-done"
};
var NAMES = {
  sessionStart: "SessionStart",
  sessionEnd: "SessionEnd",
  beforeSubmitPrompt: "UserPromptSubmit",
  preToolUse: "PreToolUse",
  postToolUse: "PostToolUse",
  postToolUseFailure: "PostToolUseFailure",
  stop: "Stop"
};
function isOlderCursor(version) {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(version);
  if (!m) return false;
  return `${m[1]}.${m[2]}.${m[3]}` < MIN_CURSOR_VERSION;
}
function createCursorHooks(journal, opts = {}) {
  const now = opts.now ?? Date.now;
  const warn = opts.warn ?? ((m) => console.warn(`warning: ${m}`));
  const warned = /* @__PURE__ */ new Set();
  return {
    translate(route, payload, leadName) {
      const b = bagOf4(payload);
      const version = str7(b.cursor_version);
      if (route !== "hook" || !version) return void 0;
      const harness = str7(b.harness);
      if (harness !== void 0 && harness !== "cursor") return void 0;
      const id = str7(b.conversation_id) ?? str7(b.session_id);
      if (!id) return void 0;
      if (isOlderCursor(version) && !warned.has(version)) {
        warned.add(version);
        warn(`Cursor CLI ${version} is older than ${MIN_CURSOR_VERSION}, the oldest tested; its sessions may read wrong`);
      }
      journal.record(b, now());
      const parent = journal.parentOf(id);
      const name = str7(b.hook_event_name) ?? "";
      const after = name === "afterAgentResponse" && journal.get(id)?.turnEnded !== void 0;
      return {
        route: "hook",
        kind: KINDS2[name] ?? "other",
        name: after ? "Stop" : NAMES[name] ?? name,
        agent: parent ? id : leadName,
        scoped: parent !== void 0,
        session: sessionKey("cursor", parent ?? id),
        tool: str7(b.tool_name),
        input: b.tool_input,
        text: str7(b.prompt),
        transcript: str7(b.transcript_path)
      };
    },
    answer: () => ({})
  };
}

// src/server/harness/cursor/journal.ts
import path21 from "node:path";
var str8 = (v) => typeof v === "string" && v !== "" ? v : void 0;
var num3 = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
function createJournal() {
  const sessions = /* @__PURE__ */ new Map();
  const parents = /* @__PURE__ */ new Map();
  const usageByGeneration = /* @__PURE__ */ new Map();
  return {
    record(b, now) {
      const id = str8(b.conversation_id) ?? str8(b.session_id);
      if (!id) return;
      const transcript = str8(b.transcript_path);
      if (transcript && path21.basename(path21.dirname(transcript)) === "subagents") {
        parents.set(id, path21.basename(path21.dirname(path21.dirname(transcript))));
      }
      let j = sessions.get(id);
      if (!j) {
        j = { id, firstSeen: now, lastSeen: now, results: [], usage: [] };
        sessions.set(id, j);
      }
      j.lastSeen = now;
      j.model = str8(b.model) ?? j.model;
      const roots = Array.isArray(b.workspace_roots) ? b.workspace_roots : [];
      j.folder = str8(roots[0]) ?? str8(b.cwd) ?? j.folder;
      const event = str8(b.hook_event_name);
      if (event === "stop") j.turnEnded = now;
      else if (event === "beforeSubmitPrompt" || event === "preToolUse" || event === "postToolUse" || event === "postToolUseFailure") {
        j.turnEnded = void 0;
        j.ended = void 0;
      }
      if (event === "sessionStart") {
        j.turnEnded = void 0;
        j.started = now;
        j.ended = void 0;
      } else if (event === "sessionEnd") {
        j.ended = now;
      } else if (event === "postToolUse" || event === "postToolUseFailure") {
        const name = str8(b.tool_name) ?? "tool";
        const result = { key: toolKey(name, b.tool_input), name, at: now };
        if (event === "postToolUse") result.output = typeof b.tool_output === "string" ? b.tool_output : JSON.stringify(b.tool_output ?? "");
        else result.error = str8(b.error_message) ?? "failed";
        const duration = num3(b.duration);
        if (duration !== void 0) result.durationMs = duration;
        j.results.push(result);
      } else if (event === "stop" || event === "afterAgentResponse") {
        const input = num3(b.input_tokens);
        const output = num3(b.output_tokens);
        if (input === void 0 && output === void 0) return;
        const turn = {
          input: input ?? 0,
          output: output ?? 0,
          cacheRead: num3(b.cache_read_tokens) ?? 0,
          cacheWrite: num3(b.cache_write_tokens) ?? 0,
          at: now
        };
        const generation = str8(b.generation_id);
        const previous = generation ? usageByGeneration.get(generation) : void 0;
        if (previous) Object.assign(previous, turn);
        else {
          j.usage.push(turn);
          if (generation) usageByGeneration.set(generation, turn);
        }
      }
    },
    get: (id) => sessions.get(id),
    parentOf: (id) => parents.get(id),
    ids: () => [...sessions.keys()]
  };
}

// src/server/harness/cursor/index.ts
var CURSOR_INFO = { id: "cursor", label: "cursor", capabilities: CURSOR_CAPABILITIES };
function createCursorHarness({ home, now = Date.now, pollMs }) {
  const projectsRoot = path22.join(home, "projects");
  const journal = createJournal();
  const look = () => createCursorLook(projectsRoot, journal, now);
  const liveNow = async () => {
    const read2 = await walk2(projectsRoot, now());
    return { read: read2, live: read2.sessions.filter((s) => isLive(s, journal, read2.now)) };
  };
  return {
    info: CURSOR_INFO,
    hooks: createCursorHooks(journal, { now }),
    look,
    async listLive(current) {
      const { read: read2, live } = await liveNow();
      const rows = await Promise.all(live.map((s) => rowOf(s, journal, current)));
      return { rows, running: live.length, look: createCursorLook(projectsRoot, journal, now, read2) };
    },
    async running(except) {
      const { live } = await liveNow();
      const id = except !== void 0 && parseSessionKey(except).harness === "cursor" ? parseSessionKey(except).id : void 0;
      return live.filter((s) => s.id !== id).length;
    },
    async listPast() {
      const read2 = await walk2(projectsRoot, now());
      const ended = read2.sessions.filter((s) => !isLive(s, journal, read2.now));
      return (await Promise.all(ended.map((s) => pastOf(s, journal)))).sort((a, b) => b.endedAt - a.endedAt);
    },
    async initial({ team, session }) {
      if (team) return void 0;
      if (session) return parseSessionKey(session).harness === "cursor" ? look().resolve(session) : void 0;
      return look().preferred("");
    },
    open: (target, sink, { marker } = {}) => openCursorFeed({ projectsRoot, journal, target, sink, marker, pollMs, now }),
    resume: (row) => resumeCommand(row.resumeFrom, parseSessionKey(row.id).id)
  };
}

// src/server/repos.ts
import { promises as fs17 } from "node:fs";
import path23 from "node:path";
var BRANCH_TTL_MS = 5e3;
var MISS_TTL_MS = 3e4;
var read = (file) => fs17.readFile(file, "utf8").catch(() => void 0);
async function locate(folder) {
  const start = path23.resolve(folder);
  if (!(await fs17.stat(start).catch(() => void 0))?.isDirectory()) return void 0;
  let dir = start;
  for (; ; ) {
    const dotGit = path23.join(dir, ".git");
    const stat3 = await fs17.stat(dotGit).catch(() => void 0);
    if (stat3?.isDirectory()) return { root: dir, gitDir: dotGit, commonDir: dotGit, worktree: false };
    if (stat3?.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(await read(dotGit) ?? "");
      if (pointer) {
        const gitDir = path23.resolve(dir, pointer[1].trim());
        const common = (await read(path23.join(gitDir, "commondir")))?.trim();
        return common ? { root: dir, gitDir, commonDir: path23.resolve(gitDir, common), worktree: true } : { root: dir, gitDir, commonDir: gitDir, worktree: false };
      }
    }
    const parent = path23.dirname(dir);
    if (parent === dir) return void 0;
    dir = parent;
  }
}
async function branchOf2(gitDir) {
  const head = (await read(path23.join(gitDir, "HEAD")))?.trim();
  const ref = head && /^ref:\s*refs\/heads\/(.+)$/.exec(head);
  return ref ? ref[1] : void 0;
}
function remoteUrl(config) {
  const urls = /* @__PURE__ */ new Map();
  let current;
  for (const line of config.split("\n")) {
    const section = /^\s*\[remote "([^"]+)"\]\s*$/.exec(line);
    if (section) {
      current = section[1];
      continue;
    }
    if (/^\s*\[/.test(line)) {
      current = void 0;
      continue;
    }
    const url = /^\s*url\s*=\s*(.+?)\s*$/.exec(line);
    if (current && url && !urls.has(current)) urls.set(current, url[1]);
  }
  return urls.get("origin") ?? [...urls.values()][0];
}
function nameOfRemote(url) {
  const bare2 = url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, "$1").replace(/^[^@/:]+@/, "").replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const parts = bare2.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return void 0;
  return parts[parts.length - 1].replace(/\.git$/, "") || void 0;
}
async function lookup(folder) {
  const found = await locate(folder);
  if (!found) return void 0;
  const key2 = await fs17.realpath(found.commonDir).catch(() => found.commonDir);
  const remote = remoteUrl(await read(path23.join(found.commonDir, "config")) ?? "");
  const folderName = path23.basename(found.commonDir) === ".git" ? path23.basename(path23.dirname(found.commonDir)) : path23.basename(found.commonDir).replace(/\.git$/, "");
  const branch = await branchOf2(found.gitDir);
  const repo = {
    key: key2,
    name: remote && nameOfRemote(remote) || folderName,
    root: found.root,
    ...branch ? { branch } : {},
    worktree: found.worktree
  };
  return { repo, gitDir: found.gitDir };
}
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function createRepos(options = {}) {
  const now = options.now ?? Date.now;
  const cache = /* @__PURE__ */ new Map();
  const lookups = /* @__PURE__ */ new Map();
  const kicked = /* @__PURE__ */ new Set();
  const listeners = /* @__PURE__ */ new Set();
  const fresh2 = (entry) => now() - entry.at <= (entry.repo ? BRANCH_TTL_MS : MISS_TTL_MS);
  const resolve = async (folder) => {
    const held = cache.get(folder);
    if (held?.repo && held.gitDir) {
      const branch = await branchOf2(held.gitDir);
      const { branch: _old, ...rest } = held.repo;
      const repo = { ...rest, ...branch ? { branch } : {} };
      cache.set(folder, { repo, gitDir: held.gitDir, at: now() });
      return repo;
    }
    const found = await lookup(folder);
    cache.set(folder, { repo: found?.repo, gitDir: found?.gitDir, at: now() });
    return found?.repo;
  };
  const of = (folder) => {
    const held = cache.get(folder);
    if (held && fresh2(held)) return Promise.resolve(held.repo);
    const running = lookups.get(folder);
    if (running) return running;
    const next = resolve(folder).finally(() => lookups.delete(folder));
    lookups.set(folder, next);
    return next;
  };
  return {
    of,
    peek(folder) {
      const held = cache.get(folder);
      if (!held || !fresh2(held)) {
        if (!kicked.has(folder)) {
          kicked.add(folder);
          const before = held?.repo;
          void of(folder).then((after) => {
            if (!same(before, after)) for (const cb of listeners) cb();
          }).catch(() => void 0).finally(() => kicked.delete(folder));
        }
      }
      return held?.repo;
    },
    onResolved(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    }
  };
}

// src/server/harness/registry.ts
var markCurrent = (rows, session, team) => rows.map((r) => ({ ...r, current: r.id === session || team !== "" && r.team === team }));
function createRegistry(harnesses, repos) {
  const lastRows = /* @__PURE__ */ new Map();
  const askAll = (what, ask) => Promise.all(
    harnesses.map(async (h) => {
      try {
        return { id: h.info.id, value: await ask(h) };
      } catch (err) {
        logError(`${h.info.id}: ${what}`, err);
        return { id: h.info.id };
      }
    })
  );
  const withRepo = async (rows) => {
    if (!repos) return rows;
    return Promise.all(
      rows.map(async (row) => {
        try {
          const repo = await repos.of(row.folder);
          return repo ? { ...row, repo } : row;
        } catch (err) {
          logError("repository of a session", err);
          return row;
        }
      })
    );
  };
  const find = (session) => harnesses.find((h) => h.info.id === parseSessionKey(session).harness);
  return {
    infos: harnesses.map((h) => h.info),
    find,
    translatorFor: (harness) => harnesses.find((h) => h.info.id === (harness ?? "claude"))?.hooks,
    async initial(asked) {
      const own = asked.session && !asked.team ? find(asked.session) : void 0;
      for (const h of own ? [own] : harnesses) {
        const target = await h.initial(asked);
        if (target) return target;
      }
      return void 0;
    },
    async resolveTeam(name) {
      let missing;
      for (const h of harnesses) {
        if (!h.info.capabilities.teams) continue;
        const found = await h.look().resolveTeam(name);
        if ("target" in found) return found;
        missing ??= found;
      }
      return missing ?? { missing: `no team ${name}` };
    },
    async preferred(looks, current) {
      for (const h of harnesses) {
        const look = looks.get(h.info.id);
        if (!look) return void 0;
        const target = await look.preferred(current);
        if (target) return target;
      }
      return void 0;
    },
    async listLive(current) {
      const answers = await askAll("list live sessions", (h) => h.listLive(current));
      for (const { id, value } of answers) if (value) lastRows.set(id, value.rows);
      return {
        // A failed read keeps the rows it had, so one bad read cannot empty the picker.
        rows: await withRepo(answers.flatMap(({ id, value }) => value?.rows ?? markCurrent(lastRows.get(id) ?? [], current, current))),
        looks: new Map(answers.flatMap(({ id, value }) => value ? [[id, value.look]] : [])),
        running: answers.reduce((n, { value }) => n + (value?.running ?? 0), 0),
        complete: answers.every(({ value }) => value !== void 0)
      };
    },
    async running(except) {
      const answers = await askAll("count running sessions", (h) => h.running(except));
      return {
        running: answers.reduce((n, { value }) => n + (value ?? 0), 0),
        complete: answers.every(({ value }) => value !== void 0)
      };
    },
    async listPast() {
      const answers = await askAll("list ended sessions", async (h) => (await h.listPast()).map((row) => {
        const resume = h.resume?.(row);
        return resume ? { ...row, resume } : row;
      }));
      if (answers.every(({ value }) => value === void 0)) {
        throw new Error("no harness could list its ended sessions");
      }
      return withRepo(answers.flatMap(({ value }) => value ?? []).sort((a, b) => b.endedAt - a.endedAt));
    }
  };
}

// src/server/index.ts
var DEFAULT_PORT = 4823;
var FOLLOW_INTERVAL_MS = 3e3;
function folderOfShown(rows, shown, session, team) {
  return (rows.find((r) => r.id === shown) ?? markCurrent(rows, session, team).find((r) => r.current))?.folder;
}
var SECONDARY_IDLE_MS = 3e4;
var IDLE_EXIT_TICKS = 10;
function parseArgs(argv) {
  let command = "run";
  let harness = "claude";
  let port = DEFAULT_PORT;
  let readOnly = false;
  let confirm = false;
  let claudeHome = process.env.CLAUDE_CONFIG_DIR || path24.join(os2.homedir(), ".claude");
  let cursorHome = path24.join(os2.homedir(), ".cursor");
  let team;
  let session;
  let cwd = process.cwd();
  let json2 = false;
  let since;
  let invalid;
  const harnessOf = (value) => {
    if (value === "claude" || value === "cursor") return value;
    invalid = `unknown --harness ${JSON.stringify(value ?? "")}: use claude or cursor`;
    return harness;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "setup" || arg === "uninstall" || arg === "measure" || arg === "console") command = arg;
    else if (arg === "--harness") harness = harnessOf(argv[++i]);
    else if (arg.startsWith("--harness=")) harness = harnessOf(arg.slice("--harness=".length));
    else if (arg === "--read-only") readOnly = true;
    else if (arg === "--yes") confirm = true;
    else if (arg === "--cwd") cwd = argv[++i];
    else if (arg.startsWith("--cwd=")) cwd = arg.slice("--cwd=".length);
    else if (arg === "--port") port = Number(argv[++i]);
    else if (arg.startsWith("--port=")) port = Number(arg.slice("--port=".length));
    else if (arg === "--claude-home") claudeHome = argv[++i];
    else if (arg.startsWith("--claude-home=")) claudeHome = arg.slice("--claude-home=".length);
    else if (arg === "--cursor-home") cursorHome = argv[++i];
    else if (arg.startsWith("--cursor-home=")) cursorHome = arg.slice("--cursor-home=".length);
    else if (arg === "--team") team = argv[++i];
    else if (arg.startsWith("--team=")) team = arg.slice("--team=".length);
    else if (arg === "--session") session = argv[++i];
    else if (arg.startsWith("--session=")) session = arg.slice("--session=".length);
    else if (arg === "--json") json2 = true;
    else if (arg === "--since") since = argv[++i];
    else if (arg.startsWith("--since=")) since = arg.slice("--since=".length);
    else if (command === "measure" && !arg.startsWith("-")) session = arg;
  }
  return {
    command,
    harness,
    port,
    readOnly,
    confirm,
    claudeHome,
    cursorHome,
    settingsPath: path24.join(claudeHome, "settings.json"),
    dbPath: path24.join(claudeHome, "team8-ai", "events.db"),
    team,
    session,
    cwd,
    json: json2,
    since,
    ...invalid ? { invalid } : {}
  };
}
function fencedSink(live, generation, current) {
  const mine = () => generation === current();
  return {
    // No caller reads this event back; the return only satisfies the contract.
    append: (kind, payload, agent) => mine() ? live.append(kind, payload, agent) : { seq: 0, ts: Date.now(), kind, agent, payload },
    replay: () => live.replay(),
    setTeam: (name) => {
      if (mine()) live.setTeam(name);
    },
    close: () => {
    }
  };
}
function modesOnFrame(state, runs, rows, session, team, facts) {
  const row = rows?.find((r) => r.current && r.id === session) ?? (team ? rows?.find((r) => r.current && r.team === team) : void 0);
  const plannedMode = row?.plannedMode ?? facts.plannedMode;
  const known = row || facts.observedMode || state.agents.length > 0 || runs.length > 0;
  if (!known) return { plannedMode, ...rows ? { sessions: rows } : {} };
  const shown = observedModeOf({
    members: state.agents.length,
    teammates: 0,
    workflow: runs.length > 0,
    subagents: Object.values(state.subagents ?? {}).filter((list) => list.length > 0).length
  });
  const observedMode = higherMode(higherMode(shown, row?.observedMode), facts.observedMode);
  return {
    observedMode,
    plannedMode,
    ...rows ? { sessions: rows.map((r) => r === row ? { ...r, observedMode, plannedMode } : r) } : {}
  };
}
function harnessesFor(cli, exists) {
  const found = [];
  const claudeHere = exists(path24.join(cli.claudeHome, "projects")) || exists(path24.join(cli.claudeHome, "settings.json"));
  if (claudeHere) found.push(createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd }));
  if (exists(cli.cursorHome)) found.push(createCursorHarness({ home: cli.cursorHome }));
  return found.length > 0 ? found : [createClaudeHarness({ home: cli.claudeHome, cwd: cli.cwd })];
}
function consoleStartArgs(cli, server) {
  return [server, "--port", String(cli.port), "--claude-home", cli.claudeHome, "--cursor-home", cli.cursorHome];
}
async function main(argv, extra = []) {
  const cli = parseArgs(argv);
  if (cli.invalid) {
    console.error(cli.invalid);
    return 1;
  }
  if (cli.command === "measure") {
    if (!cli.session) {
      console.error("usage: measure <session-id> [--since <ISO time>] [--json]");
      return 1;
    }
    return runMeasure({ claudeHome: cli.claudeHome, sessionId: cli.session, json: cli.json, since: cli.since }, (text) => console.log(text));
  }
  if ((cli.command === "setup" || cli.command === "uninstall") && cli.harness === "cursor") {
    console.log(
      await runCursorSetup({
        hooksPath: path24.join(cli.cursorHome, "hooks.json"),
        port: cli.port,
        confirm: cli.confirm,
        uninstall: cli.command === "uninstall",
        restartScript: RESTART_SCRIPT,
        hasCli: () => new Promise((resolve) => execFile6("cursor-agent", ["--version"], (err) => resolve(!err)))
      })
    );
    return 0;
  }
  if (cli.command === "console") {
    const server2 = path24.join(PLUGIN_DIR, "dist", "server", "index.js");
    const logPath = path24.join(cli.claudeHome, "team8-ai.log");
    return runConsole({
      port: cli.port,
      logPath,
      isUp: async () => {
        try {
          const res = await fetch(`http://127.0.0.1:${cli.port}/health`, { signal: AbortSignal.timeout(1e3) });
          return res.ok && (await res.json()).ok === true;
        } catch {
          return false;
        }
      },
      start: () => {
        mkdirSync2(path24.dirname(logPath), { recursive: true });
        const out = openSync(logPath, "a");
        spawn(process.execPath, consoleStartArgs(cli, server2), { detached: true, stdio: ["ignore", out, out] }).unref();
      },
      open: (url) => spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref()
    });
  }
  if (cli.command === "setup" || cli.command === "uninstall") {
    const guard = checkClaudeVersion(await readClaudeVersion());
    if (!guard.ok) console.warn(`warning: ${guard.message}`);
    console.log(
      await runSetup({
        settingsPath: cli.settingsPath,
        port: cli.port,
        confirm: cli.confirm,
        uninstall: cli.command === "uninstall"
      })
    );
    return 0;
  }
  process.on("unhandledRejection", (err) => logError("unhandled rejection", err));
  process.on("uncaughtException", (err) => logError("uncaught exception", err));
  const installed = harnessesFor(cli, existsSync2);
  if (installed.some((h) => h.info.id === "claude")) {
    const guard = checkClaudeVersion(await readClaudeVersion());
    console.log(guard.ok ? guard.message : `warning: ${guard.message}`);
  }
  const server = createBootingServer();
  let port;
  try {
    port = await listen(server, cli.port);
  } catch (err) {
    logError(`port ${cli.port} unavailable, exiting`, err);
    process.exit(1);
  }
  const fallback = installed.find((h) => h.info.id === "claude") ?? installed[0];
  const repos = createRepos();
  const registry = createRegistry([...installed, ...extra], repos);
  const booted = await registry.initial({ team: cli.team, session: cli.session });
  let leadSessionId = booted?.session || void 0;
  const store = openStore(cli.dbPath, booted?.team ?? "");
  const permits = createPermits();
  const outbox = createOutbox();
  const briefs = createBriefs({ publish: () => hub.publish(), enabled: () => briefOn() });
  const plans = createPlanReader();
  let switching = false;
  let build = await readBuildInfo(fileURLToPath2(import.meta.url), cli.claudeHome);
  let watching = cli.session ? { kind: "session", id: cli.session } : cli.team ? { kind: "team", name: cli.team } : { kind: "auto" };
  const record = recordPathFor(cli.dbPath, port);
  let recording = Promise.resolve();
  const watch2 = (next) => {
    watching = next;
    const entry = { pid: process.pid, port, version: build.version, watching };
    recording = recording.then(() => writeConsoleRecord(record, entry)).catch((err) => logError("console record", err));
  };
  watch2(watching);
  const publish = () => {
    const events = store.replay();
    const sessionFolder = liveRows ? folderOfShown(liveRows, (currentTeam ? leadSessionId : currentSession) ?? "", currentSession, currentTeam) : void 0;
    const where = { repoOf: (folder) => repos.peek(folder), sessionFolder };
    const team = project(events, cli.readOnly, Date.now(), where);
    const workflows = foldWorkflows(events, where);
    const lead = (team.agents.find((a) => a.isLead) ?? team.agents[0])?.name;
    briefs.observe({ agents: team.agents, tasks: team.tasks }, hub.clients > 0);
    const foreign = permits.list().filter((p) => p.session !== void 0);
    const rows = liveRows ? markCurrent(liveRows, currentSession, currentTeam).map((r) => foreign.some((p) => p.session === r.id) ? { ...r, needsYou: true } : r) : void 0;
    return {
      ...team,
      needsYou: [...team.needsYou, ...foreign.flatMap((p) => p.session === leadSessionId && p.card ? [p.card] : [])],
      // Hook-supplied values win; the disk-derived ones are the floor, so the
      // header is right whether or not the status line is installed.
      sessionName: team.sessionName ?? leadFacts.sessionName,
      branch: team.branch ?? leadFacts.branch,
      // A session with no team config projects '' here; the picker needs the id
      // to name and mark the session on screen.
      leadSessionId: team.leadSessionId || (leadSessionId ?? ""),
      ...leadSessionId ? { harness: parseSessionKey(leadSessionId).harness } : {},
      harnesses: registry.infos,
      mode: modeOf(team.agents.length, workflows),
      ...modesOnFrame(team, workflows, rows, currentSession || leadSessionId, currentTeam, leadFacts),
      switching,
      // '' is no session: a team whose config names no lead has none to reach.
      leadReachable: !!leadSessionId && outbox.reachable(leadSessionId),
      watching,
      build,
      workflows,
      brief: briefs.current(),
      // Keyed on the server's own lead session, not team.leadSessionId: a
      // session with no team config projects that as '' for every session.
      plan: lead ? plans.read(events, lead) : void 0
    };
  };
  const hub = createStream(publish);
  repos.onResolved(() => hub.publish());
  const live = {
    append(kind, payload, agent) {
      const ev = store.append(kind, payload, agent);
      hub.publish();
      return ev;
    },
    replay: () => store.replay(),
    setTeam: (name) => store.setTeam(name),
    close: () => store.close()
  };
  let generation = 0;
  let currentTeam = booted?.team ?? "";
  let currentSession = booted?.team ? "" : leadSessionId ?? "";
  const shownSession = () => (currentTeam ? leadSessionId : currentSession) ?? "";
  const briefOn = () => registry.find(shownSession())?.info.capabilities.brief ?? true;
  let liveRows;
  let liveRowsJson = "";
  const markers = /* @__PURE__ */ new Map();
  const openTarget = (gen, target) => (
    // With nothing to show yet, what forms next is a Claude Code team.
    (registry.find(target?.session ?? "") ?? fallback).open(target, fencedSink(live, gen, () => generation), {
      marker: target && markers.get(target.key),
      onTarget: ({ team, session }) => {
        if (gen !== generation) return;
        if (team !== void 0) {
          store.setTeam(team);
          currentTeam = team;
        }
        leadSessionId = session;
      }
    })
  );
  let feed = openTarget(generation, booted);
  await feed.load();
  let leadFacts = {};
  const factsOf = async (session, members = 1, look = registry.find(session)?.look()) => {
    try {
      return await look?.facts(session, members);
    } catch (err) {
      logError(`read ${session}`, err);
      return void 0;
    }
  };
  const secondaries = /* @__PURE__ */ new Map();
  const openSecondary = async (sessionId) => {
    const harness = registry.find(sessionId);
    const look = harness?.look();
    const target = await look?.resolve(sessionId);
    if (!harness || !target?.known) return null;
    let ownFacts = await factsOf(target.about, 1, look) ?? {};
    const own = openStore(cli.dbPath, "");
    const snapshot = () => {
      const events = own.replay();
      const state = project(events, true);
      const workflows = foldWorkflows(events);
      return {
        ...state,
        leadSessionId: state.leadSessionId || target.session,
        harness: parseSessionKey(sessionId).harness,
        harnesses: registry.infos,
        mode: modeOf(state.agents.length, workflows),
        workflows,
        build,
        // Its own session, not the main console's: the tab writes its URL and
        // marks its picker row from these.
        watching: { kind: "session", id: sessionId },
        leadReachable: false,
        ...modesOnFrame(state, workflows, liveRows && markCurrent(liveRows, sessionId, target.team ?? ""), target.about, target.team, ownFacts)
      };
    };
    const secHub = createStream(snapshot);
    const secFeed = harness.open(target, {
      append(kind, payload, agent) {
        const ev = own.append(kind, payload, agent);
        secHub.publish();
        return ev;
      },
      replay: () => own.replay()
    });
    await secFeed.load();
    return {
      hub: secHub,
      async refresh(looks) {
        ownFacts = await factsOf(target.about, 1, looks.get(harness.info.id)) ?? ownFacts;
        secHub.publish();
      },
      close() {
        secFeed.close();
        secHub.close();
        own.close();
      }
    };
  };
  const secondaryFor = (sessionId) => {
    let pending = secondaries.get(sessionId);
    if (!pending) {
      pending = openSecondary(sessionId);
      secondaries.set(sessionId, pending);
      pending.then((s) => {
        if (!s) secondaries.delete(sessionId);
      }, () => secondaries.delete(sessionId));
    }
    return pending;
  };
  const showing = (sessionId) => sessionId === leadSessionId || sessionId === currentSession || // A re-keyed team's config names a lead id no tab ever asks for.
  watching.kind === "session" && watching.id === sessionId;
  const streamFor = async (sessionId) => {
    if (showing(sessionId)) return hub;
    if (hub.clients === 0 && !switching) {
      const outcome = await selectSession(sessionId);
      if (outcome.ok) return hub;
      if (outcome.reason === "missing") return null;
    }
    return (await secondaryFor(sessionId))?.hub ?? null;
  };
  const claimTab = async (tab, sessionId) => {
    hub.retag(tab, sessionId);
    for (const pending of [...secondaries.values()]) {
      const sec2 = await Promise.race([pending, null]).catch(() => null);
      for (const { res } of sec2?.hub.release((who) => who.tab !== tab) ?? []) hub.adopt(res, { session: sessionId, tab });
    }
  };
  const rehome = async (target, asked = target, tab) => {
    if (tab) await claimTab(tab, asked);
    const strays = hub.release((who) => who.session === void 0 || who.session === target || who.session === asked);
    for (const id of /* @__PURE__ */ new Set([target, asked])) {
      const promoted = secondaries.get(id);
      if (!promoted) continue;
      secondaries.delete(id);
      const sec2 = await promoted.catch(() => null);
      if (!sec2) continue;
      for (const { res, who } of sec2.hub.release(() => false)) hub.adopt(res, who);
      sec2.close();
    }
    for (const { res, who } of strays) {
      const sec2 = who.session === void 0 ? null : await secondaryFor(who.session).catch(() => null);
      if (sec2) sec2.hub.adopt(res, who);
      else res.end();
    }
  };
  const idleSince = /* @__PURE__ */ new Map();
  const reapSecondaries = () => {
    for (const [id, pending] of secondaries) {
      void pending.then((sec2) => {
        if (!sec2 || secondaries.get(id) !== pending) return;
        if (sec2.hub.clients > 0) {
          idleSince.delete(id);
          return;
        }
        const since = idleSince.get(id) ?? Date.now();
        idleSince.set(id, since);
        if (Date.now() - since < SECONDARY_IDLE_MS) return;
        secondaries.delete(id);
        idleSince.delete(id);
        sec2.close();
      }, () => {
      });
    }
  };
  const leaveTarget = (asked) => {
    const marker = feed.close();
    if (currentSession !== "" && asked === currentSession) {
      markers.delete(currentSession);
      return;
    }
    if (currentSession !== "") store.setTeam(currentSession);
    markers.set(currentTeam || currentSession, marker);
  };
  const moveTo = async (target, facts, asked, tab) => {
    hub.publish();
    const gen = ++generation;
    leaveTarget(target.team === void 0 ? void 0 : asked);
    store.setTeam(target.key);
    leadSessionId = target.session;
    currentTeam = target.team ?? "";
    currentSession = target.team === void 0 ? target.session : "";
    leadFacts = facts;
    feed = openTarget(gen, target);
    await feed.load();
    await rehome(target.session, asked, tab);
    hub.publish();
  };
  const shows = (target) => target.key === (currentTeam || currentSession);
  const formedBy = async (target, session) => {
    if (session === "") return false;
    if (target.session === session) return true;
    return (await registry.find(target.session)?.look().resolve(session))?.team === target.team;
  };
  const overtaken = (target) => ({
    ok: false,
    reason: "busy",
    message: `another pick came in before the switch to ${target}`
  });
  const selectTeam = async (team) => {
    if (team === currentTeam) {
      watch2({ kind: "team", name: team });
      return { ok: true, changed: false };
    }
    if (switching) {
      return { ok: false, reason: "busy", message: `a team switch is already running \u2014 retry ${team}` };
    }
    switching = true;
    const before = watching;
    try {
      const found = await registry.resolveTeam(team);
      if ("missing" in found) return { ok: false, reason: "missing", message: found.missing };
      const { target } = found;
      const asked = await formedBy(target, currentSession) ? currentSession : void 0;
      const facts = await factsOf(target.session, target.members) ?? {};
      if (watching !== before) return overtaken(team);
      await moveTo(target, facts, asked);
      watch2({ kind: "team", name: team });
      return { ok: true, changed: true };
    } finally {
      switching = false;
      hub.publish();
    }
  };
  const targetOf2 = async (looks) => {
    if (watching.kind === "team") return void 0;
    if (watching.kind === "auto") return registry.preferred(looks, currentTeam);
    return looks.get(parseSessionKey(watching.id).harness)?.resolve(watching.id);
  };
  const selectSession = async (sessionId, tab) => {
    if (switching) {
      return {
        ok: false,
        reason: "busy",
        message: `a team switch is already running \u2014 retry ${sessionId}`
      };
    }
    switching = true;
    const before = watching;
    try {
      const look = registry.find(sessionId)?.look();
      const target = await look?.resolve(sessionId);
      if (!target?.known) return { ok: false, reason: "missing", message: `no session ${sessionId}` };
      const facts = shows(target) ? {} : await factsOf(target.session, target.members, look) ?? {};
      if (watching !== before) return overtaken(sessionId);
      watch2({ kind: "session", id: sessionId });
      if (shows(target)) {
        if (tab) await claimTab(tab, sessionId);
        return { ok: true, changed: false };
      }
      await moveTo(target, facts, sessionId, tab);
      return { ok: true, changed: true };
    } finally {
      switching = false;
      hub.publish();
    }
  };
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(follower);
    feed.close();
    hub.close();
    server.close();
    store.close();
    process.exit(0);
  };
  const stopIdle = async () => {
    logInfo("no claude session is running, stopping");
    watch2({ kind: "auto" });
    await recording;
    stop();
  };
  server.removeAllListeners("request");
  server.on("request", createHttpHandler({
    permits,
    outbox,
    leadSessionId: () => leadSessionId,
    messaging: () => registry.find(shownSession())?.messaging,
    briefEnabled: briefOn,
    hooks: createHookHandlers({
      store: live,
      translatorFor: (harness) => registry.translatorFor(harness),
      permits,
      readOnly: cli.readOnly,
      leadSessionId: () => leadSessionId,
      publish: () => hub.publish(),
      onAgentActivity: (agent) => void feed.activity(agent),
      // Respond first: the hook's curl treats a dropped reply as a crash and
      // runs console-restart.sh, which would bring this console straight back.
      onSessionEnd: (sid) => setTimeout(() => {
        void registry.running(sid).then(({ running, complete }) => complete && running === 0 ? stopIdle() : void 0).catch((err) => logError("session end", err));
      }, 250)
    }),
    stream: hub,
    state: publish,
    readOnly: cli.readOnly,
    history: (agent) => transcriptHistory(store.replay(), agent),
    lineText: (agent, id) => transcriptLineText(store.replay(), agent, id),
    planTask: (n) => plans.task(n),
    // Only the lead session's own runs are searched: that is the session the
    // feed scopes runs to, so a run on the frame is a run under it.
    workflowScript: async (runId) => {
      const lead = leadSessionId ?? "";
      const known = new Set(foldWorkflows(store.replay()).map((run2) => run2.runId));
      return await registry.find(lead)?.workflowScript?.(lead, runId, known) ?? null;
    },
    selectTeam,
    selectSession,
    listPast: () => registry.listPast(),
    streamFor,
    generateBrief: async (sessionId) => {
      const state = publish();
      if (sessionId !== state.leadSessionId && sessionId !== state.teamName) return null;
      return briefs.generate({ agents: state.agents, tasks: state.tasks });
    },
    onShutdown: stop
  }));
  console.log(`team8-ai on http://127.0.0.1:${port}${cli.readOnly ? " (read-only)" : ""}`);
  let idleTicks = 0;
  const followRealTeam = async () => {
    if (switching) return;
    const gen = generation;
    const { rows, running, complete, looks } = await registry.listLive(currentTeam || currentSession);
    build = withInstalled(build, await installedVersion(cli.claudeHome));
    const mine = rows.find((r) => r.current);
    const shown = shownSession();
    const facts = mine ? { sessionName: mine.title, branch: mine.branch, observedMode: mine.observedMode, plannedMode: mine.plannedMode } : await factsOf(shown, 1, looks.get(parseSessionKey(shown).harness)) ?? leadFacts;
    if (gen !== generation) return;
    const learned = JSON.stringify(facts) !== JSON.stringify(leadFacts);
    leadFacts = facts;
    idleTicks = running > 0 ? 0 : complete ? idleTicks + 1 : idleTicks;
    if (idleTicks >= IDLE_EXIT_TICKS) {
      await stopIdle();
      return;
    }
    const json2 = JSON.stringify(rows);
    if (json2 !== liveRowsJson) {
      liveRows = rows;
      liveRowsJson = json2;
      hub.publish();
      for (const pending of secondaries.values()) void pending.then((sec2) => sec2?.refresh(looks), () => {
      });
    } else if (learned) {
      hub.publish();
    }
    const asked = watching;
    const target = await targetOf2(looks);
    if (!target || shows(target)) return;
    const found = await factsOf(target.session, target.members, looks.get(parseSessionKey(target.session).harness)) ?? {};
    if (switching || gen !== generation || watching !== asked || shows(target)) return;
    switching = true;
    try {
      logInfo(`following ${target.key}`);
      await moveTo(target, found, asked.kind === "session" ? asked.id : void 0);
    } catch (err) {
      logError("follow", err);
    } finally {
      switching = false;
      hub.publish();
    }
  };
  const follower = setInterval(() => {
    void followRealTeam();
    reapSecondaries();
  }, FOLLOW_INTERVAL_MS);
  follower.unref();
  void followRealTeam();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return 0;
}
if (process.argv[1] && import.meta.url.endsWith(path24.basename(process.argv[1]))) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }).catch((err) => {
    logError("boot failed", err);
    process.exit(1);
  });
}
export {
  DEFAULT_PORT,
  FOLLOW_INTERVAL_MS,
  IDLE_EXIT_TICKS,
  SECONDARY_IDLE_MS,
  consoleStartArgs,
  fencedSink,
  folderOfShown,
  harnessesFor,
  main,
  parseArgs
};
